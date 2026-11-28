import { ApiError, jsonError } from "@/lib/auth";
import { consumeRateLimit, database, ensureDatabase, first, id, now, run } from "@/lib/database";
import { hashLicense, randomNonce, verifyDeviceSignature, withinClockWindow } from "@/lib/crypto";
import { requireDeviceNotBlocked } from "@/lib/device-blocks";
import { ActiveSession, consumeChallenge, issueLease, requireActiveProjectApp } from "@/lib/license-api";

type ActivateBody = { project_id?: string; app_id?: string; card_code?: string; installation_id?: string; device_name?: string; fingerprint_hash?: string; device_public_key?: JsonWebKey; platform?: string; os_version?: string; timestamp?: number; nonce?: string; signature?: string; client_version?: string };

export async function POST(request: Request) {
  try {
    await ensureDatabase();
    const body = await request.json() as ActivateBody;
    const required = body.project_id && body.app_id && body.card_code && body.installation_id && body.device_public_key && body.timestamp && body.nonce && body.signature;
    if (!required) throw new ApiError(400, "REQUEST_INVALID", "激活请求字段不完整");
    if (!await consumeRateLimit(`activate:${body.project_id}:${body.installation_id}`, 10, 60)) throw new ApiError(429, "RATE_LIMITED", "激活尝试过于频繁，请稍后重试");
    if (!withinClockWindow(Number(body.timestamp))) throw new ApiError(401, "TIMESTAMP_INVALID", "客户端时间与服务器偏差过大");
    const app = await requireActiveProjectApp(body.project_id!, body.app_id!);
    if (compareVersions(body.client_version ?? "0.0.0", app.min_version) < 0) throw new ApiError(426, "APP_VERSION_BLOCKED", `客户端版本过旧，最低版本为 ${app.min_version}`);
    await consumeChallenge(body.project_id!, body.app_id!, body.installation_id!, body.nonce!);
    const canonical = `${body.project_id}\n${body.app_id}\n${body.installation_id}\n${body.nonce}\n${body.timestamp}`;
    if (!await verifyDeviceSignature(body.device_public_key!, canonical, body.signature!)) throw new ApiError(401, "SIGNATURE_INVALID", "设备激活签名无效");
    await requireDeviceNotBlocked(body.project_id!, body.installation_id!, body.device_public_key!);

    const codeHash = await hashLicense(body.project_id!, body.card_code!);
    const license = await first<{ id: string; project_id: string; plan_id: string; status: string; activated_at: string | null; expires_at: string | null; max_devices: number; duration_days: number | null; plan_name: string; entitlements: string }>(`SELECT l.id, l.project_id, l.plan_id, l.status, l.activated_at, l.expires_at, l.max_devices, pl.duration_days, pl.name AS plan_name, pl.entitlements
      FROM licenses l JOIN plans pl ON pl.id = l.plan_id WHERE l.project_id = ? AND l.code_hash = ?`, body.project_id, codeHash);
    if (!license) throw new ApiError(404, "LICENSE_NOT_FOUND", "卡密不存在");
    if (["frozen", "revoked", "expired"].includes(license.status)) throw new ApiError(403, `LICENSE_${license.status.toUpperCase()}`, "卡密当前不可用");
    if (license.expires_at && new Date(license.expires_at) <= new Date()) {
      await run("UPDATE licenses SET status = 'expired', updated_at = ? WHERE id = ?", now(), license.id);
      throw new ApiError(403, "LICENSE_EXPIRED", "卡密已过期");
    }
    const existingDevice = await first<{ id: string; status: string; public_key_jwk: string }>("SELECT id, status, public_key_jwk FROM devices WHERE license_id = ? AND installation_id = ?", license.id, body.installation_id);
    const count = await first<{ count: number }>("SELECT COUNT(*) AS count FROM devices WHERE license_id = ? AND status != 'unbound'", license.id);
    if (!existingDevice && Number(count?.count ?? 0) >= license.max_devices) throw new ApiError(409, "DEVICE_LIMIT_REACHED", "卡密已达到最大设备数");
    const timestamp = now();
    const deviceId = existingDevice?.id ?? id("dev");
    if (existingDevice) {
      if (existingDevice.status === "blocked") throw new ApiError(403, "DEVICE_BLOCKED", "设备已被封禁");
      if (!await verifyDeviceSignature(JSON.parse(existingDevice.public_key_jwk), canonical, body.signature!)) {
        throw new ApiError(409, "DEVICE_KEY_CHANGED", "当前安装的设备密钥已变更，请先解绑原设备再激活");
      }
      await database().prepare("UPDATE devices SET name = ?, public_key_jwk = ?, fingerprint_hash = ?, platform = ?, os_version = ?, last_seen_at = ?, updated_at = ? WHERE id = ?")
        .bind(body.device_name ?? "Windows设备", JSON.stringify(body.device_public_key), body.fingerprint_hash ?? "unknown", body.platform ?? "windows", body.os_version ?? null, timestamp, timestamp, deviceId).run();
    } else {
      await database().prepare("INSERT INTO devices(id, project_id, license_id, installation_id, name, public_key_jwk, fingerprint_hash, platform, os_version, status, last_seen_at, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'trusted', ?, ?, ?)")
        .bind(deviceId, body.project_id, license.id, body.installation_id, body.device_name ?? "Windows设备", JSON.stringify(body.device_public_key), body.fingerprint_hash ?? "unknown", body.platform ?? "windows", body.os_version ?? null, timestamp, timestamp, timestamp).run();
    }
    let expiresAt = license.expires_at;
    if (!license.activated_at && license.duration_days) expiresAt = new Date(Date.now() + license.duration_days * 86400000).toISOString();
    const activated = await run(`UPDATE licenses SET status = 'active', activated_at = COALESCE(activated_at, ?),
      expires_at = COALESCE(expires_at, ?), updated_at = ? WHERE id = ? AND status IN ('unused', 'active')`,
      timestamp, expiresAt, timestamp, license.id);
    if (activated.meta.changes !== 1) throw new ApiError(403, "LICENSE_UNAVAILABLE", "卡密当前不可用");
    await run("UPDATE sessions SET status = 'revoked' WHERE device_id = ? AND status = 'active'", deviceId);
    const sessionId = id("sess");
    const sessionExpires = new Date(Date.now() + 30 * 60000).toISOString();
    const leaseExpires = new Date(Date.now() + 12 * 3600000).toISOString();
    await database().prepare("INSERT INTO sessions(id, project_id, app_id, license_id, device_id, token_id, status, expires_at, lease_expires_at, last_seen_at, ip_address, created_at) VALUES(?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)")
      .bind(sessionId, body.project_id, body.app_id, license.id, deviceId, randomNonce(18), sessionExpires, leaseExpires, timestamp, request.headers.get("cf-connecting-ip"), timestamp).run();
    const session: ActiveSession = { id: sessionId, project_id: body.project_id!, app_id: body.app_id!, license_id: license.id, device_id: deviceId, status: "active", expires_at: sessionExpires, lease_expires_at: leaseExpires, public_key_jwk: JSON.stringify(body.device_public_key), device_status: "trusted", license_status: "active", license_expires_at: expiresAt, plan_name: license.plan_name, entitlements: license.entitlements };
    return Response.json({ code: "LICENSE_ACTIVE", message: "激活成功", server_time: Math.floor(Date.now() / 1000), data: { session_id: sessionId, device_id: deviceId, license_id: license.id, expires_at: expiresAt, ...(await issueLease(session)) } });
  } catch (error) { return jsonError(error); }
}

function compareVersions(left: string, right: string) { const a = left.split(".").map(Number), b = right.split(".").map(Number); for (let i = 0; i < Math.max(a.length, b.length); i++) { const diff = (a[i] || 0) - (b[i] || 0); if (diff) return diff; } return 0; }
