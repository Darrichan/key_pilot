import { jsonError } from "@/lib/auth";
import { consumeRateLimit, ensureDatabase, now, run } from "@/lib/database";
import { authenticateHeartbeat, issueLease } from "@/lib/license-api";

export async function POST(request: Request) {
  try {
    await ensureDatabase();
    const body = await request.json() as { project_id?: string; session_id?: string; timestamp?: number; nonce?: string; signature?: string };
    if (body.session_id && !await consumeRateLimit(`heartbeat:${body.session_id}`, 60, 60)) return Response.json({ code: "RATE_LIMITED", message: "心跳频率超出项目策略" }, { status: 429 });
    const session = await authenticateHeartbeat(body);
    const timestamp = now();
    await run("UPDATE devices SET last_seen_at = ?, updated_at = ? WHERE id = ?", timestamp, timestamp, session.device_id);
    return Response.json({ code: "HEARTBEAT_OK", message: "授权有效", server_time: Math.floor(Date.now() / 1000), data: await issueLease(session) });
  } catch (error) { return jsonError(error); }
}
