import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { audit, ensureDatabase, first, now, run } from "@/lib/database";

export async function GET(request: Request) {
  try {
    const user = await requireAdmin(request);
    const projectId = new URL(request.url).searchParams.get("project_id");
    if (!projectId) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    await requireProjectRole(user.userId, projectId);
    await ensureDatabase();
    return Response.json({ settings: await first("SELECT * FROM project_settings WHERE project_id = ?", projectId) });
  } catch (error) { return jsonError(error); }
}

export async function PUT(request: Request) {
  try {
    const user = await requireAdmin(request);
    const body = await request.json() as { project_id?: string; heartbeat_seconds?: number; lease_hours?: number; offline_grace_hours?: number; max_devices?: number; replay_protection?: boolean; auto_freeze_risk?: boolean };
    if (!body.project_id) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    await requireProjectRole(user.userId, body.project_id, ["owner", "admin"]);
    const heartbeat = Math.max(30, Math.min(3600, Number(body.heartbeat_seconds ?? 180)));
    const lease = Math.max(1, Math.min(168, Number(body.lease_hours ?? 12)));
    const offline = Math.max(0, Math.min(720, Number(body.offline_grace_hours ?? 24)));
    const maxDevices = Math.max(1, Math.min(20, Number(body.max_devices ?? 1)));
    await run(`INSERT INTO project_settings(project_id, heartbeat_seconds, lease_hours, offline_grace_hours, max_devices, replay_protection, auto_freeze_risk, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id) DO UPDATE SET heartbeat_seconds=excluded.heartbeat_seconds, lease_hours=excluded.lease_hours,
      offline_grace_hours=excluded.offline_grace_hours, max_devices=excluded.max_devices, replay_protection=excluded.replay_protection, auto_freeze_risk=excluded.auto_freeze_risk, updated_at=excluded.updated_at`,
      body.project_id, heartbeat, lease, offline, maxDevices, body.replay_protection === false ? 0 : 1, body.auto_freeze_risk === false ? 0 : 1, now());
    await audit(user.userId, body.project_id, "settings.update", "project_settings", body.project_id, { heartbeat, lease, offline, maxDevices });
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
