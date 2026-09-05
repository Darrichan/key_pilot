import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { all } from "@/lib/database";

export async function GET(request: Request) {
  try {
    const user = await requireAdmin(request), url = new URL(request.url), projectId = url.searchParams.get("project_id");
    if (!projectId) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    await requireProjectRole(user.userId, projectId, ["owner", "admin"]);
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") ?? 100)));
    return Response.json({ logs: await all("SELECT id, user_id, action, resource_type, resource_id, detail, created_at FROM audit_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?", projectId, limit) });
  } catch (error) { return jsonError(error); }
}
