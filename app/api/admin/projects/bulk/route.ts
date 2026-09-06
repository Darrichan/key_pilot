import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { all, audit, database, now } from "@/lib/database";

export const dynamic = "force-dynamic";

type ProjectRecord = { id: string; name: string };

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request);
    const body = await request.json() as { project_ids?: string[]; action?: "enable" | "disable" };
    const projectIds = [...new Set((body.project_ids ?? []).filter((value): value is string => typeof value === "string" && value.length > 0))];
    if (!projectIds.length || projectIds.length > 25) throw new ApiError(400, "VALIDATION_ERROR", "请选择 1 至 25 个项目");
    if (!body.action || !["enable", "disable"].includes(body.action)) throw new ApiError(400, "ACTION_INVALID", "批量操作仅支持启用或停用");

    const placeholders = projectIds.map(() => "?").join(",");
    const projects = await all<ProjectRecord>(`SELECT id, name FROM projects WHERE id IN (${placeholders})`, ...projectIds);
    if (projects.length !== projectIds.length) throw new ApiError(404, "PROJECT_NOT_FOUND", "所选项目中有项目不存在");
    for (const projectId of projectIds) await requireProjectRole(user.userId, projectId, ["owner", "admin"]);

    const status = body.action === "enable" ? "active" : "disabled";
    const statements = [
      database().prepare(`UPDATE projects SET status = ?, updated_at = ? WHERE id IN (${placeholders})`).bind(status, now(), ...projectIds),
    ];
    if (body.action === "disable") statements.push(database().prepare(`UPDATE sessions SET status = 'revoked' WHERE project_id IN (${placeholders})`).bind(...projectIds));
    await database().batch(statements);
    await Promise.all(projects.map((project) => audit(user.userId, project.id, `project.${body.action}`, "project", project.id, { bulk: true })));
    return Response.json({ ok: true, action: body.action, affected: projectIds.length });
  } catch (error) { return jsonError(error); }
}
