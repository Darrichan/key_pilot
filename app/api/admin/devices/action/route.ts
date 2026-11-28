import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { audit, database, first, now, prepareAudit, run } from "@/lib/database";
import { DeviceBlockMatches, DeviceIsBlocked } from "@/lib/device-blocks";

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request);
    const body = await request.json() as { device_id?: string; action?: "block" | "unblock" | "unbind" | "logout" };
    const deviceId = body.device_id;
    if (!deviceId) throw new ApiError(404, "DEVICE_NOT_FOUND", "设备不存在");
    const device = await first<{ project_id: string; block_id: string | null }>(
      `SELECT d.project_id, (SELECT b.id FROM project_device_blocks b WHERE ${DeviceBlockMatches}
        ORDER BY b.created_at, b.id LIMIT 1) AS block_id FROM devices d WHERE d.id = ?`, deviceId);
    const detached = !device && body.action === "unblock"
      ? await first<{ project_id: string }>("SELECT project_id FROM project_device_blocks WHERE id = ?", deviceId) : null;
    const projectId = device?.project_id ?? detached?.project_id;
    if (!projectId) throw new ApiError(404, "DEVICE_NOT_FOUND", "设备不存在");
    await requireProjectRole(user.userId, projectId, ["owner", "admin", "operator"]);
    const db = database();
    if (body.action === "block") {
      await db.batch([
        db.prepare(`INSERT INTO project_device_blocks(id, project_id, installation_id, key_x, key_y, name, created_at)
          SELECT d.id, d.project_id, d.installation_id, json_extract(d.public_key_jwk, '$.x'),
            json_extract(d.public_key_jwk, '$.y'), d.name, ?
          FROM devices d WHERE d.id = ? AND d.project_id = ? AND NOT ${DeviceIsBlocked}`)
          .bind(now(), deviceId, projectId),
        db.prepare(`UPDATE sessions SET status = 'revoked' WHERE project_id = ? AND status = 'active'
          AND device_id IN (SELECT d.id FROM devices d WHERE d.project_id = ? AND ${DeviceIsBlocked})`).bind(projectId, projectId),
        prepareAudit(user.userId, projectId, "device.block", "device", deviceId, { scope: "project" }),
      ]);
      return Response.json({ ok: true });
    }
    if (body.action === "unblock") {
      const blockId = device?.block_id ?? (detached ? deviceId : null);
      if (blockId) {
        await db.batch([
          db.prepare("DELETE FROM project_device_blocks WHERE id = ? AND project_id = ?").bind(blockId, projectId),
          db.prepare("UPDATE devices SET status = 'trusted', updated_at = ? WHERE id = ? AND project_id = ? AND status = 'blocked'")
            .bind(now(), blockId, projectId),
          prepareAudit(user.userId, projectId, "device.unblock", "device", blockId, { scope: "project" }),
        ]);
      }
      return Response.json({ ok: true });
    }
    if (body.action === "unbind") {
      await db.batch([
        db.prepare("UPDATE sessions SET status = 'revoked' WHERE device_id = ?").bind(deviceId),
        db.prepare("DELETE FROM devices WHERE id = ?").bind(deviceId),
      ]);
    } else if (body.action === "logout") {
      await run("UPDATE sessions SET status = 'revoked' WHERE device_id = ?", deviceId);
    } else throw new ApiError(400, "ACTION_INVALID", "不支持的设备操作");
    await audit(user.userId, projectId, `device.${body.action}`, "device", deviceId);
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
