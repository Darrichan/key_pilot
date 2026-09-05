import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { all, audit, id, now, run } from "@/lib/database";

export async function GET(request: Request) {
  try {
    const user = await requireAdmin(request); const projectId = new URL(request.url).searchParams.get("project_id");
    if (!projectId) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    await requireProjectRole(user.userId, projectId);
    return Response.json({ apps: await all("SELECT id, name, platform, status, min_version, latest_version, download_url, announcement, created_at FROM apps WHERE project_id = ? ORDER BY created_at", projectId) });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request); const body = await request.json() as { project_id?: string; name?: string; platform?: string };
    if (!body.project_id || !body.name?.trim()) throw new ApiError(400, "VALIDATION_ERROR", "项目ID和客户端名称不能为空");
    await requireProjectRole(user.userId, body.project_id, ["owner", "admin"]);
    const appId = id("app"), timestamp = now();
    await run("INSERT INTO apps(id, project_id, name, platform, status, min_version, latest_version, created_at, updated_at) VALUES(?, ?, ?, ?, 'active', '1.0.0', '1.0.0', ?, ?)", appId, body.project_id, body.name.trim(), body.platform ?? "generic", timestamp, timestamp);
    await audit(user.userId, body.project_id, "app.create", "app", appId, { name: body.name, platform: body.platform });
    return Response.json({ app: { id: appId, name: body.name, platform: body.platform ?? "generic", status: "active" } }, { status: 201 });
  } catch (error) { return jsonError(error); }
}

export async function PUT(request: Request) {
  try {
    const user = await requireAdmin(request); const body = await request.json() as { project_id?: string; app_id?: string; status?: string; min_version?: string; latest_version?: string; download_url?: string; announcement?: string };
    if (!body.project_id || !body.app_id) throw new ApiError(400, "VALIDATION_ERROR", "缺少项目ID或客户端ID");
    await requireProjectRole(user.userId, body.project_id, ["owner", "admin"]);
    await run("UPDATE apps SET status = COALESCE(?, status), min_version = COALESCE(?, min_version), latest_version = COALESCE(?, latest_version), download_url = COALESCE(?, download_url), announcement = COALESCE(?, announcement), updated_at = ? WHERE id = ? AND project_id = ?", body.status ?? null, body.min_version ?? null, body.latest_version ?? null, body.download_url ?? null, body.announcement ?? null, now(), body.app_id, body.project_id);
    await audit(user.userId, body.project_id, "app.update", "app", body.app_id, body as Record<string, unknown>);
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
