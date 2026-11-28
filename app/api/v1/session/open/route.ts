import { ApiError, jsonError } from "@/lib/auth";
import { database, ensureDatabase, first, id, now, run } from "@/lib/database";
import { randomNonce, verifyDeviceSignature, withinClockWindow } from "@/lib/crypto";
import { DeviceIsBlocked } from "@/lib/device-blocks";
import { ActiveSession, consumeChallenge, issueLease, requireActiveProjectApp } from "@/lib/license-api";

type OpenBody = { project_id?: string; app_id?: string; installation_id?: string; timestamp?: number; nonce?: string; signature?: string; client_version?: string };

export async function POST(request: Request) {
  try {
    await ensureDatabase();
    const body = await request.json() as OpenBody;
    if (!body.project_id || !body.app_id || !body.installation_id || !body.timestamp || !body.nonce || !body.signature) throw new ApiError(400, "REQUEST_INVALID", "打开会话字段不完整");
    if (!withinClockWindow(body.timestamp)) throw new ApiError(401, "TIMESTAMP_INVALID", "客户端时间与服务器偏差过大");
    const app = await requireActiveProjectApp(body.project_id, body.app_id);
    if (compareVersions(body.client_version ?? "0.0.0", app.min_version) < 0) throw new ApiError(426, "APP_VERSION_BLOCKED", `客户端版本过旧，最低版本为 ${app.min_version}`);
    await consumeChallenge(body.project_id, body.app_id, body.installation_id, body.nonce);
    const binding = await first<ActiveSession>(`SELECT '' AS id, d.project_id, ? AS app_id, d.license_id, d.id AS device_id, 'active' AS status, '' AS expires_at, '' AS lease_expires_at,
      d.public_key_jwk, CASE WHEN ${DeviceIsBlocked} THEN 'blocked' ELSE d.status END AS device_status,
      l.status AS license_status, l.expires_at AS license_expires_at, pl.name AS plan_name, pl.entitlements
      FROM devices d JOIN licenses l ON l.id = d.license_id JOIN plans pl ON pl.id = l.plan_id
      WHERE d.project_id = ? AND d.installation_id = ? ORDER BY d.updated_at DESC LIMIT 1`, body.app_id, body.project_id, body.installation_id);
    if (!binding) throw new ApiError(404, "DEVICE_NOT_BOUND", "设备尚未激活");
    if (binding.device_status === "blocked") throw new ApiError(403, "DEVICE_BLOCKED", "该设备已在当前项目封禁");
    if (binding.device_status !== "trusted" || binding.license_status !== "active") throw new ApiError(403, "LICENSE_UNAVAILABLE", "设备或卡密当前不可用");
    if (binding.license_expires_at && new Date(binding.license_expires_at) <= new Date()) {
      await run("UPDATE licenses SET status = 'expired', updated_at = ? WHERE id = ?", now(), binding.license_id);
      await run("UPDATE sessions SET status = 'revoked' WHERE license_id = ? AND status = 'active'", binding.license_id);
      throw new ApiError(403, "LICENSE_EXPIRED", "卡密已过期");
    }
    const canonical = `${body.project_id}\n${body.app_id}\n${body.installation_id}\n${body.nonce}\n${body.timestamp}`;
    if (!await verifyDeviceSignature(JSON.parse(binding.public_key_jwk), canonical, body.signature)) throw new ApiError(401, "SIGNATURE_INVALID", "设备签名无效");
    const timestamp = now();
    const sessionId = id("sess");
    const sessionExpires = new Date(Date.now() + 30 * 60000).toISOString();
    const leaseExpires = new Date(Date.now() + 12 * 3600000).toISOString();
    await database().prepare("UPDATE sessions SET status = 'revoked' WHERE device_id = ? AND status = 'active'").bind(binding.device_id).run();
    await database().prepare("INSERT INTO sessions(id, project_id, app_id, license_id, device_id, token_id, status, expires_at, lease_expires_at, last_seen_at, ip_address, created_at) VALUES(?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)")
      .bind(sessionId, body.project_id, body.app_id, binding.license_id, binding.device_id, randomNonce(18), sessionExpires, leaseExpires, timestamp, request.headers.get("cf-connecting-ip"), timestamp).run();
    return Response.json({ code: "SESSION_OPEN", message: "登录成功", server_time: Math.floor(Date.now() / 1000), data: { session_id: sessionId, device_id: binding.device_id, ...(await issueLease({ ...binding, id: sessionId, app_id: body.app_id, expires_at: sessionExpires, lease_expires_at: leaseExpires })) } });
  } catch (error) { return jsonError(error); }
}

function compareVersions(left: string, right: string) { const a = left.split(".").map(Number), b = right.split(".").map(Number); for (let i = 0; i < Math.max(a.length, b.length); i++) { const diff = (a[i] || 0) - (b[i] || 0); if (diff) return diff; } return 0; }
