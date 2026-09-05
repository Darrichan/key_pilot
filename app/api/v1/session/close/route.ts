import { jsonError } from "@/lib/auth";
import { ensureDatabase, run } from "@/lib/database";
import { authenticateHeartbeat } from "@/lib/license-api";

export async function POST(request: Request) {
  try {
    await ensureDatabase();
    const body = await request.json() as { project_id?: string; session_id?: string; timestamp?: number; nonce?: string; signature?: string };
    const session = await authenticateHeartbeat(body);
    await run("UPDATE sessions SET status = 'closed' WHERE id = ?", session.id);
    return Response.json({ code: "SESSION_CLOSED", message: "会话已安全退出" });
  } catch (error) { return jsonError(error); }
}
