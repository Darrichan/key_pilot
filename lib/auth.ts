import { env } from "cloudflare:workers";
import { all, ensureDatabase, first } from "./database";
import { adminFromSession, assertSameOrigin } from "./admin-auth";

export type AdminContext = { userId: string; email: string; displayName: string };

export async function requireAdmin(request: Request): Promise<AdminContext> {
  await ensureDatabase();
  const userId = request.headers.get("oai-authenticated-user-id");
  const email = request.headers.get("oai-authenticated-user-email");
  if (env.TRUST_OAI_AUTH_HEADERS === "true" && userId && email) return { userId, email, displayName: decodeName(request) ?? email };

  const sessionAdmin = await adminFromSession(request);
  if (sessionAdmin) {
    try { assertSameOrigin(request); } catch { throw new ApiError(403, "INVALID_ORIGIN", "请求来源校验失败"); }
    return { userId: sessionAdmin.id, email: `${sessionAdmin.username}@keypilot.local`, displayName: sessionAdmin.display_name };
  }

  const url = new URL(request.url);
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    return { userId: "local-admin", email: "admin@localhost", displayName: "本地管理员" };
  }
  throw new ApiError(401, "AUTH_REQUIRED", "请先登录管理后台");
}

export async function requireProjectRole(userId: string, projectId: string, allowed = ["owner", "admin", "operator", "viewer"]) {
  const project = await first<{ owner_user_id: string }>("SELECT owner_user_id FROM projects WHERE id = ?", projectId);
  if (!project) throw new ApiError(404, "PROJECT_NOT_FOUND", "项目不存在");
  if (project.owner_user_id === userId) return "owner";
  const member = await first<{ role: string }>("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?", projectId, userId);
  if (!member || !allowed.includes(member.role)) throw new ApiError(403, "PROJECT_FORBIDDEN", "没有此项目的操作权限");
  return member.role;
}

export async function projectIdsForUser(userId: string) {
  const rows = await all<{ id: string }>("SELECT id FROM projects WHERE owner_user_id = ? UNION SELECT project_id AS id FROM project_members WHERE user_id = ?", userId, userId);
  return rows.map((row) => row.id);
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export function jsonError(error: unknown) {
  if (error instanceof ApiError) return Response.json({ code: error.code, message: error.message }, { status: error.status });
  const message = error instanceof Error ? error.message : "服务器内部错误";
  return Response.json({ code: "INTERNAL_ERROR", message }, { status: 500 });
}

function decodeName(request: Request) {
  const value = request.headers.get("oai-authenticated-user-full-name");
  if (!value || request.headers.get("oai-authenticated-user-full-name-encoding") !== "percent-encoded-utf-8") return null;
  try { return decodeURIComponent(value); } catch { return null; }
}
