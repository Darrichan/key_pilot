import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { audit, database, first, id, now } from "@/lib/database";
import { encryptLicenseCode, hashLicense, maskCode, randomCode, randomPrefix } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request);
    const payload = await request.json() as { project_id?: string; plan_id?: string; amount?: number; prefix?: string; max_devices?: number };
    if (!payload.project_id) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    await requireProjectRole(user.userId, payload.project_id, ["owner", "admin", "operator"]);
    const amount = Math.max(1, Math.min(1000, Number(payload.amount ?? 100)));
    const plan = payload.plan_id
      ? await first<{ id: string; max_devices: number; initial_uses: number | null }>("SELECT id, max_devices, initial_uses FROM plans WHERE id = ? AND project_id = ? AND status = 'active'", payload.plan_id, payload.project_id)
      : await first<{ id: string; max_devices: number; initial_uses: number | null }>("SELECT id, max_devices, initial_uses FROM plans WHERE project_id = ? AND status = 'active' ORDER BY created_at LIMIT 1", payload.project_id);
    if (!plan) throw new ApiError(404, "PLAN_NOT_FOUND", "项目下没有可用套餐");
    const requestedPrefix = (payload.prefix ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    const prefix = requestedPrefix || randomPrefix();
    const maxDevices = Math.max(1, Math.min(20, Number(payload.max_devices ?? plan.max_devices ?? 1)));
    const batchId = id("batch");
    const timestamp = now();
    await database().prepare("INSERT INTO license_batches(id, project_id, plan_id, prefix, quantity, created_by, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)")
      .bind(batchId, payload.project_id, plan.id, prefix, amount, user.userId, timestamp).run();
    const codes: string[] = [];
    const created: Array<{ id: string; code: string; masked: string }> = [];
    const prepared: D1PreparedStatement[] = [];
    for (let index = 0; index < amount; index++) {
      const code = randomCode(prefix);
      const licenseId = id("lic");
      codes.push(code);
      created.push({ id: licenseId, code, masked: maskCode(code) });
      prepared.push(database().prepare("INSERT INTO licenses(id, project_id, plan_id, batch_id, code_hash, code_masked, code_ciphertext, status, remaining_uses, max_devices, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, 'unused', ?, ?, ?, ?)")
        .bind(licenseId, payload.project_id, plan.id, batchId, await hashLicense(payload.project_id, code), maskCode(code), await encryptLicenseCode(code), plan.initial_uses, maxDevices, timestamp, timestamp));
      if (prepared.length === 50) { await database().batch(prepared.splice(0)); }
    }
    if (prepared.length) await database().batch(prepared);
    await audit(user.userId, payload.project_id, "license.generate", "license_batch", batchId, { quantity: amount, prefix, max_devices: maxDevices, plan_id: plan.id });
    return Response.json({ batch_id: batchId, quantity: amount, prefix, max_devices: maxDevices, codes, licenses: created, warning: "完整卡密只在本次响应中返回，请立即安全保存。" }, { status: 201 });
  } catch (error) { return jsonError(error); }
}
