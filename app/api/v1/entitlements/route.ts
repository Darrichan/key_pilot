import { jsonError } from "@/lib/auth";
import { ensureDatabase } from "@/lib/database";
import { authenticateHeartbeat } from "@/lib/license-api";

export async function POST(request: Request) {
  try {
    await ensureDatabase();
    const body = await request.json() as { project_id?: string; session_id?: string; timestamp?: number; nonce?: string; signature?: string };
    const session = await authenticateHeartbeat(body);
    return Response.json({ code: "ENTITLEMENTS_OK", data: { plan: session.plan_name, entitlements: JSON.parse(session.entitlements) } });
  } catch (error) { return jsonError(error); }
}
