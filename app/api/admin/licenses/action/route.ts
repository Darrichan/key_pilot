import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { audit, first, now, run } from "@/lib/database";

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request);
    const body = await request.json() as { license_id?: string; action?: string; days?: number; uses?: number };
    const license = body.license_id ? await first<{ project_id: string; expires_at: string | null; remaining_uses: number | null }>("SELECT project_id, expires_at, remaining_uses FROM licenses WHERE id = ?", body.license_id) : null;
    if (!license) throw new ApiError(404, "LICENSE_NOT_FOUND", "卡密不存在");
    await requireProjectRole(user.userId, license.project_id, ["owner", "admin", "operator"]);
    const timestamp = now();
    if (body.action === "freeze" || body.action === "revoke" || body.action === "unfreeze") {
      const status = body.action === "freeze" ? "frozen" : body.action === "revoke" ? "revoked" : "active";
      await run("UPDATE licenses SET status = ?, updated_at = ? WHERE id = ?", status, timestamp, body.license_id);
      if (status !== "active") await run("UPDATE sessions SET status = 'revoked' WHERE license_id = ?", body.license_id);
    } else if (body.action === "extend") {
      const base = license.expires_at && new Date(license.expires_at) > new Date() ? new Date(license.expires_at) : new Date();
      base.setUTCDate(base.getUTCDate() + Math.max(1, Math.min(3650, Number(body.days ?? 30))));
      await run("UPDATE licenses SET expires_at = ?, updated_at = ? WHERE id = ?", base.toISOString(), timestamp, body.license_id);
    } else if (body.action === "add_uses") {
      await run("UPDATE licenses SET remaining_uses = COALESCE(remaining_uses, 0) + ?, updated_at = ? WHERE id = ?", Math.max(1, Number(body.uses ?? 100)), timestamp, body.license_id);
    } else throw new ApiError(400, "ACTION_INVALID", "不支持的卡密操作");
    await audit(user.userId, license.project_id, `license.${body.action}`, "license", body.license_id ?? null, { days: body.days, uses: body.uses });
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
