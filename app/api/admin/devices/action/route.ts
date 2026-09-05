import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { audit, first, now, run } from "@/lib/database";

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request);
    const body = await request.json() as { device_id?: string; action?: "block" | "unblock" | "unbind" | "logout" };
    const device = body.device_id ? await first<{ project_id: string }>("SELECT project_id FROM devices WHERE id = ?", body.device_id) : null;
    if (!device) throw new ApiError(404, "DEVICE_NOT_FOUND", "设备不存在");
    await requireProjectRole(user.userId, device.project_id, ["owner", "admin", "operator"]);
    if (body.action === "unbind") {
      await run("UPDATE sessions SET status = 'revoked' WHERE device_id = ?", body.device_id);
      await run("DELETE FROM devices WHERE id = ?", body.device_id);
    } else if (body.action === "logout") {
      await run("UPDATE sessions SET status = 'revoked' WHERE device_id = ?", body.device_id);
    } else if (body.action === "block" || body.action === "unblock") {
      await run("UPDATE devices SET status = ?, updated_at = ? WHERE id = ?", body.action === "block" ? "blocked" : "trusted", now(), body.device_id);
      if (body.action === "block") await run("UPDATE sessions SET status = 'revoked' WHERE device_id = ?", body.device_id);
    } else throw new ApiError(400, "ACTION_INVALID", "不支持的设备操作");
    await audit(user.userId, device.project_id, `device.${body.action}`, "device", body.device_id ?? null);
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
