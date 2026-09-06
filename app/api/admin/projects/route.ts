import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { audit, database, first, id, now } from "@/lib/database";
import { DEFAULT_DURATION_PLANS } from "@/lib/plans";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request);
    const payload = await request.json() as { name?: string; code?: string; environment?: string };
    const name = payload.name?.trim();
    const code = payload.code?.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
    if (!name || !code) throw new ApiError(400, "VALIDATION_ERROR", "项目名称和编码不能为空");
    const timestamp = now();
    const projectId = id("prj");
    const appId = id("app");
    const plans = DEFAULT_DURATION_PLANS.map((plan) => ({ ...plan, id: id("plan") }));
    const annualPlan = plans.find((plan) => plan.durationDays === 365)!;
    await database().batch([
      database().prepare("INSERT INTO projects(id, owner_user_id, name, code, environment, status, color, created_at, updated_at) VALUES(?, ?, ?, ?, ?, 'active', '#ef7b45', ?, ?)").bind(projectId, user.userId, name, code, payload.environment === "production" ? "production" : "testing", timestamp, timestamp),
      database().prepare("INSERT INTO apps(id, project_id, name, platform, status, min_version, latest_version, created_at, updated_at) VALUES(?, ?, ?, 'generic', 'active', '1.0.0', '1.0.0', ?, ?)").bind(appId, projectId, `${name}客户端`, timestamp, timestamp),
      ...plans.map((plan) => database().prepare("INSERT INTO plans(id, project_id, name, kind, duration_days, max_devices, entitlements, status, created_at, updated_at) VALUES(?, ?, ?, 'duration', ?, 1, '[\"CORE\"]', 'active', ?, ?)").bind(plan.id, projectId, plan.name, plan.durationDays, timestamp, timestamp)),
      database().prepare("INSERT INTO project_settings(project_id, heartbeat_seconds, lease_hours, offline_grace_hours, max_devices, replay_protection, auto_freeze_risk, updated_at) VALUES(?, 180, 12, 24, 1, 1, 1, ?)").bind(projectId, timestamp),
    ]);
    await audit(user.userId, projectId, "project.create", "project", projectId, { name, code });
    return Response.json({ project: { id: projectId, name, code, environment: payload.environment ?? "testing", status: "active", color: "#ef7b45", apps: 1, licenses: 0 }, app_id: appId, plan_id: annualPlan.id, plan_ids: plans.map((plan) => plan.id) }, { status: 201 });
  } catch (error) { return jsonError(error); }
}

export async function PUT(request: Request) {
  try {
    const user = await requireAdmin(request);
    const body = await request.json() as { project_id?: string; name?: string; environment?: string; status?: "active" | "disabled" | "archived" };
    if (!body.project_id) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    await requireProjectRole(user.userId, body.project_id, ["owner", "admin"]);
    await database().prepare("UPDATE projects SET name = COALESCE(?, name), environment = COALESCE(?, environment), status = COALESCE(?, status), updated_at = ? WHERE id = ?")
      .bind(body.name?.trim() || null, body.environment ?? null, body.status ?? null, now(), body.project_id).run();
    if (body.status === "disabled" || body.status === "archived") await database().prepare("UPDATE sessions SET status = 'revoked' WHERE project_id = ?").bind(body.project_id).run();
    await audit(user.userId, body.project_id, "project.update", "project", body.project_id, body as Record<string, unknown>);
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireAdmin(request);
    const body = await request.json() as { project_id?: string; confirmation_code?: string };
    if (!body.project_id) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    const project = await first<{ id: string; owner_user_id: string; name: string; code: string }>("SELECT id, owner_user_id, name, code FROM projects WHERE id = ?", body.project_id);
    if (!project) throw new ApiError(404, "PROJECT_NOT_FOUND", "项目不存在");
    if (project.owner_user_id !== user.userId) throw new ApiError(403, "OWNER_REQUIRED", "只有项目所有者可以删除项目");
    if (body.confirmation_code?.trim().toUpperCase() !== project.code) throw new ApiError(400, "CONFIRMATION_MISMATCH", "请输入正确的项目编码确认删除");
    const owned = await first<{ count: number }>("SELECT COUNT(*) AS count FROM projects WHERE owner_user_id = ?", user.userId);
    if (Number(owned?.count ?? 0) <= 1) throw new ApiError(409, "LAST_PROJECT_REQUIRED", "至少需要保留一个项目");

    const projectId = project.id;
    await database().batch([
      database().prepare("DELETE FROM sessions WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM request_nonces WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM challenges WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM security_events WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM devices WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM licenses WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM license_batches WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM plans WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM apps WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM project_settings WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM project_members WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM audit_logs WHERE project_id = ?").bind(projectId),
      database().prepare("DELETE FROM projects WHERE id = ? AND owner_user_id = ?").bind(projectId, user.userId),
    ]);
    await audit(user.userId, null, "project.delete", "project", projectId, { name: project.name, code: project.code });
    return Response.json({ ok: true, deleted: { id: projectId, name: project.name, code: project.code } });
  } catch (error) { return jsonError(error); }
}
