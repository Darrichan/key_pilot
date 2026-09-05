import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { all, audit, id, now, run } from "@/lib/database";

export async function GET(request: Request) {
  try {
    const user = await requireAdmin(request); const projectId = new URL(request.url).searchParams.get("project_id");
    if (!projectId) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    await requireProjectRole(user.userId, projectId, ["owner", "admin"]);
    return Response.json({ members: await all("SELECT user_id, role, created_at FROM project_members WHERE project_id = ? ORDER BY created_at", projectId) });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request); const body = await request.json() as { project_id?: string; user_id?: string; role?: string };
    if (!body.project_id || !body.user_id) throw new ApiError(400, "VALIDATION_ERROR", "缺少项目ID或用户ID");
    await requireProjectRole(user.userId, body.project_id, ["owner"]);
    const role = ["admin", "operator", "viewer"].includes(body.role ?? "") ? body.role! : "viewer";
    await run("INSERT INTO project_members(id, project_id, user_id, role, created_at) VALUES(?, ?, ?, ?, ?) ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role", id("member"), body.project_id, body.user_id, role, now());
    await audit(user.userId, body.project_id, "member.upsert", "project_member", body.user_id, { role });
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireAdmin(request); const body = await request.json() as { project_id?: string; user_id?: string };
    if (!body.project_id || !body.user_id) throw new ApiError(400, "VALIDATION_ERROR", "缺少项目ID或用户ID");
    await requireProjectRole(user.userId, body.project_id, ["owner"]);
    await run("DELETE FROM project_members WHERE project_id = ? AND user_id = ?", body.project_id, body.user_id);
    await audit(user.userId, body.project_id, "member.remove", "project_member", body.user_id);
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
