import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { all } from "@/lib/database";

export async function GET(request: Request) {
  try {
    const user = await requireAdmin(request), url = new URL(request.url), projectId = url.searchParams.get("project_id");
    if (!projectId) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    await requireProjectRole(user.userId, projectId, ["owner", "admin"]);
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") ?? 100)));
    const logs = await all(`SELECT a.id, a.user_id, a.action, a.resource_type, a.resource_id, a.detail, a.created_at,
      COALESCE(admin.display_name, admin.username, a.user_id) AS operator,
      CASE
        WHEN a.resource_type = 'license' THEN COALESCE(l.code_masked, a.resource_id)
        WHEN a.resource_type = 'license_batch' THEN COALESCE('批次 ' || b.prefix, a.resource_id)
        WHEN a.resource_type = 'project' THEN COALESCE(p.name, a.resource_id)
        ELSE COALESCE(a.resource_id, p.name)
      END AS resource_label
      FROM audit_logs a
      LEFT JOIN admin_accounts admin ON admin.id = a.user_id
      LEFT JOIN projects p ON p.id = a.project_id
      LEFT JOIN licenses l ON a.resource_type = 'license' AND l.id = a.resource_id
      LEFT JOIN license_batches b ON a.resource_type = 'license_batch' AND b.id = a.resource_id
      WHERE a.project_id = ? AND a.resource_type IN ('project', 'license', 'license_batch')
      ORDER BY a.created_at DESC LIMIT ?`, projectId, limit);
    return Response.json({ logs });
  } catch (error) { return jsonError(error); }
}
