import { ApiError, jsonError } from "@/lib/auth";
import { ensureDatabase } from "@/lib/database";
import { assertSameOrigin, loginAdmin, sessionCookie } from "@/lib/admin-auth";

export async function POST(request: Request) {
  try {
    await ensureDatabase();
    try { assertSameOrigin(request); } catch { throw new ApiError(403, "INVALID_ORIGIN", "请求来源校验失败"); }
    const body = await request.json() as { username?: string; password?: string };
    const result = await loginAdmin(request, body.username ?? "", body.password ?? "");
    if (result?.limited) throw new ApiError(429, "LOGIN_RATE_LIMITED", "登录尝试过多，请15分钟后再试");
    if (!result) throw new ApiError(401, "INVALID_CREDENTIALS", "用户名或密码错误");
    return Response.json({ ok: true, user: { username: result.account.username, displayName: result.account.display_name } }, {
      headers: { "set-cookie": sessionCookie(result.token, request), "cache-control": "no-store" },
    });
  } catch (error) { return jsonError(error); }
}
