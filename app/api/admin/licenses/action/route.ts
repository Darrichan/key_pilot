import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { audit, first, now, run } from "@/lib/database";

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request);
    const body = await request.json() as { license_id?: string; action?: string; days?: number; uses?: number; plan_id?: string };
    const license = body.license_id ? await first<{ project_id: string; plan_id: string; activated_at: string | null; expires_at: string | null; remaining_uses: number | null }>("SELECT project_id, plan_id, activated_at, expires_at, remaining_uses FROM licenses WHERE id = ?", body.license_id) : null;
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
    } else if (body.action === "change_plan") {
      if (!body.plan_id) throw new ApiError(400, "PLAN_REQUIRED", "请选择套餐");
      const plan = await first<{ id: string; name: string; kind: string; duration_days: number | null; initial_uses: number | null; max_devices: number }>("SELECT id, name, kind, duration_days, initial_uses, max_devices FROM plans WHERE id = ? AND project_id = ? AND status = 'active'", body.plan_id, license.project_id);
      if (!plan) throw new ApiError(404, "PLAN_NOT_FOUND", "套餐不存在或已停用");
      if (plan.id === license.plan_id) return Response.json({ ok: true, plan: { id: plan.id, name: plan.name }, license: { expires_at: license.expires_at, remaining_uses: license.remaining_uses } });
      let expiresAt: string | null = null;
      let remainingUses: number | null = null;
      if (plan.kind === "duration" && license.activated_at) {
        expiresAt = new Date(Date.now() + Math.max(1, Number(plan.duration_days ?? 1)) * 86400000).toISOString();
      } else if (plan.kind === "usage") {
        remainingUses = Math.max(1, Number(plan.initial_uses ?? 1));
      }
      await run("UPDATE licenses SET plan_id = ?, expires_at = ?, remaining_uses = ?, max_devices = ?, updated_at = ? WHERE id = ?", plan.id, expiresAt, remainingUses, Math.max(1, Number(plan.max_devices ?? 1)), timestamp, body.license_id);
      await run("UPDATE sessions SET status = 'revoked' WHERE license_id = ?", body.license_id);
      await audit(user.userId, license.project_id, "license.change_plan", "license", body.license_id ?? null, { previous_plan_id: license.plan_id, plan_id: plan.id });
      return Response.json({ ok: true, plan: { id: plan.id, name: plan.name }, license: { expires_at: expiresAt, remaining_uses: remainingUses } });
    } else throw new ApiError(400, "ACTION_INVALID", "不支持的卡密操作");
    await audit(user.userId, license.project_id, `license.${body.action}`, "license", body.license_id ?? null, { days: body.days, uses: body.uses, plan_id: body.plan_id });
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
