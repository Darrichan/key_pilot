import { ApiError, jsonError } from "@/lib/auth";
import { ensureDatabase, first } from "@/lib/database";
import { requireActiveProjectApp } from "@/lib/license-api";

export async function GET(request: Request) {
  try {
    await ensureDatabase();
    const url = new URL(request.url);
    const projectId = url.searchParams.get("project_id");
    const appId = url.searchParams.get("app_id");
    if (!projectId || !appId) throw new ApiError(400, "REQUEST_INVALID", "缺少project_id或app_id");
    await requireActiveProjectApp(projectId, appId);
    const app = await first<Record<string, unknown>>("SELECT id AS app_id, name, platform, min_version, latest_version, download_url, announcement FROM apps WHERE project_id = ? AND id = ?", projectId, appId);
    return Response.json({ code: "RELEASE_OK", data: app });
  } catch (error) { return jsonError(error); }
}
