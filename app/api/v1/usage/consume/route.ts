import { ApiError, jsonError } from "@/lib/auth";
import { ensureDatabase, first, now, run } from "@/lib/database";
import { authenticateHeartbeat } from "@/lib/license-api";

export async function POST(request: Request) {
  try {
    await ensureDatabase();
    const body = await request.json() as { project_id?: string; session_id?: string; timestamp?: number; nonce?: string; signature?: string; amount?: number };
    const session = await authenticateHeartbeat(body);
    const amount = Math.max(1, Math.min(100000, Number(body.amount ?? 1)));
    const license = await first<{ remaining_uses: number | null }>("SELECT remaining_uses FROM licenses WHERE id = ?", session.license_id);
    if (license?.remaining_uses === null || license?.remaining_uses === undefined) throw new ApiError(409, "LICENSE_NOT_USAGE_BASED", "当前卡密不是次数卡");
    const result = await run("UPDATE licenses SET remaining_uses = remaining_uses - ?, status = CASE WHEN remaining_uses - ? <= 0 THEN 'expired' ELSE status END, updated_at = ? WHERE id = ? AND remaining_uses >= ?", amount, amount, now(), session.license_id, amount);
    if (!result.meta.changes) throw new ApiError(409, "USAGE_INSUFFICIENT", "卡密剩余次数不足");
    const updated = await first<{ remaining_uses: number }>("SELECT remaining_uses FROM licenses WHERE id = ?", session.license_id);
    if (updated?.remaining_uses === 0) await run("UPDATE sessions SET status = 'revoked' WHERE license_id = ?", session.license_id);
    return Response.json({ code: "USAGE_CONSUMED", data: { consumed: amount, remaining_uses: updated?.remaining_uses ?? 0 } });
  } catch (error) { return jsonError(error); }
}
