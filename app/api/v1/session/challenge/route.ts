import { ApiError, jsonError } from "@/lib/auth";
import { consumeRateLimit, ensureDatabase } from "@/lib/database";
import { createChallenge, requireActiveProjectApp } from "@/lib/license-api";

export async function POST(request: Request) {
  try {
    await ensureDatabase();
    const body = await request.json() as { project_id?: string; app_id?: string; installation_id?: string };
    if (!body.project_id || !body.app_id || !body.installation_id) throw new ApiError(400, "REQUEST_INVALID", "project_id、app_id和installation_id不能为空");
    const clientIp = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for") ?? "unknown";
    if (!await consumeRateLimit(`challenge:${body.project_id}:${clientIp}`, 60, 60)) throw new ApiError(429, "RATE_LIMITED", "挑战请求过于频繁，请稍后重试");
    await requireActiveProjectApp(body.project_id, body.app_id);
    return Response.json({ code: "CHALLENGE_CREATED", data: await createChallenge(body.project_id, body.app_id, body.installation_id) });
  } catch (error) { return jsonError(error); }
}
