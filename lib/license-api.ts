import { ApiError } from "./auth";
import { database, first, id, now, run } from "./database";
import { randomNonce, signLease, verifyDeviceSignature, withinClockWindow } from "./crypto";
import { DeviceIsBlocked } from "./device-blocks";

export type ActiveSession = {
  id: string; project_id: string; app_id: string; license_id: string; device_id: string;
  status: string; expires_at: string; lease_expires_at: string; public_key_jwk: string;
  device_status: string; license_status: string; license_expires_at: string | null; plan_name: string; entitlements: string;
  plan_status?: string;
};

export async function requireActiveProjectApp(projectId: string, appId: string) {
  const row = await first<{ project_status: string; app_status: string; min_version: string; latest_version: string }>(`SELECT p.status AS project_status, a.status AS app_status, a.min_version, a.latest_version
    FROM projects p JOIN apps a ON a.project_id = p.id WHERE p.id = ? AND a.id = ?`, projectId, appId);
  if (!row) throw new ApiError(404, "APP_NOT_FOUND", "项目或客户端不存在");
  if (row.project_status !== "active" || row.app_status !== "active") throw new ApiError(403, "APP_DISABLED", "项目或客户端已停用");
  return row;
}

export async function consumeChallenge(projectId: string, appId: string, installationId: string, nonce: string) {
  const challenge = await first<{ id: string; expires_at: string; used_at: string | null }>("SELECT id, expires_at, used_at FROM challenges WHERE project_id = ? AND app_id = ? AND installation_id = ? AND nonce = ?", projectId, appId, installationId, nonce);
  if (!challenge || challenge.used_at || new Date(challenge.expires_at) <= new Date()) throw new ApiError(401, "CHALLENGE_INVALID", "挑战不存在、已过期或已使用");
  const consumed = await run("UPDATE challenges SET used_at = ? WHERE id = ? AND used_at IS NULL", now(), challenge.id);
  if (consumed.meta.changes !== 1) throw new ApiError(401, "CHALLENGE_INVALID", "挑战不存在、已过期或已使用");
}

export async function issueLease(session: ActiveSession) {
  const settings = await first<{ heartbeat_seconds: number; lease_hours: number; offline_grace_hours: number }>("SELECT heartbeat_seconds, lease_hours, offline_grace_hours FROM project_settings WHERE project_id = ?", session.project_id);
  const issuedAt = Math.floor(Date.now() / 1000);
  const leaseHours = Number(settings?.lease_hours ?? 12);
  const configuredLeaseExpiry = Date.now() + leaseHours * 3600000;
  const licenseExpiry = session.license_expires_at ? new Date(session.license_expires_at).getTime() : Number.POSITIVE_INFINITY;
  const leaseExpires = new Date(Math.min(configuredLeaseExpiry, Number.isFinite(licenseExpiry) ? licenseExpiry : configuredLeaseExpiry));
  const sessionExpires = new Date(Date.now() + 30 * 60000);
  const renewed = await run(`UPDATE sessions SET expires_at = ?, lease_expires_at = ?, last_seen_at = ? WHERE id = ? AND status = 'active'
    AND EXISTS(SELECT 1 FROM devices d WHERE d.id = sessions.device_id AND d.status = 'trusted' AND NOT ${DeviceIsBlocked})`,
    sessionExpires.toISOString(), leaseExpires.toISOString(), now(), session.id);
  if (renewed.meta.changes !== 1) throw new ApiError(403, "SESSION_REVOKED", "授权已失效");
  const signed = await signLease({
    iss: "keypilot", aud: session.app_id, sub: session.license_id, project_id: session.project_id,
    device_id: session.device_id, session_id: session.id, plan: session.plan_name,
    entitlements: safeJson(session.entitlements, []), iat: issuedAt, exp: Math.floor(leaseExpires.getTime() / 1000),
    license_expires_at: session.license_expires_at,
    heartbeat_seconds: Number(settings?.heartbeat_seconds ?? 180), offline_grace_hours: Number(settings?.offline_grace_hours ?? 24),
  });
  return { lease: signed.token, lease_expires_at: leaseExpires.toISOString(), license_expires_at: session.license_expires_at, session_expires_at: sessionExpires.toISOString(), heartbeat_seconds: Number(settings?.heartbeat_seconds ?? 180), server_key_id: signed.keyId, server_public_key: signed.publicKey };
}

export async function authenticateHeartbeat(body: { project_id?: string; session_id?: string; timestamp?: number; nonce?: string; signature?: string }) {
  if (!body.project_id || !body.session_id || !body.timestamp || !body.nonce || !body.signature) throw new ApiError(400, "REQUEST_INVALID", "缺少会话签名字段");
  if (!withinClockWindow(Number(body.timestamp))) throw new ApiError(401, "TIMESTAMP_INVALID", "客户端时间与服务器偏差过大");
  try { await run("INSERT INTO request_nonces(id, project_id, nonce, created_at) VALUES(?, ?, ?, ?)", id("nonce"), body.project_id, body.nonce, now()); }
  catch { throw new ApiError(409, "REQUEST_REPLAYED", "请求随机数已使用"); }
  const session = await requireTrustedSession(body.project_id, body.session_id);
  const valid = await verifyDeviceSignature(JSON.parse(session.public_key_jwk), `${body.session_id}\n${body.timestamp}\n${body.nonce}`, body.signature);
  if (!valid) throw new ApiError(401, "SIGNATURE_INVALID", "设备签名无效");
  return session;
}

export async function requireTrustedSession(projectId: string, sessionId: string) {
  const session = await first<ActiveSession>(`SELECT s.id, s.project_id, s.app_id, s.license_id, s.device_id, s.status, s.expires_at, s.lease_expires_at,
    d.public_key_jwk, CASE WHEN ${DeviceIsBlocked} THEN 'blocked' ELSE d.status END AS device_status,
    l.status AS license_status, l.expires_at AS license_expires_at, pl.name AS plan_name, pl.entitlements, pl.status AS plan_status
    FROM sessions s JOIN devices d ON d.id = s.device_id JOIN licenses l ON l.id = s.license_id JOIN plans pl ON pl.id = l.plan_id
    WHERE s.id = ? AND s.project_id = ?`, sessionId, projectId);
  if (!session) throw new ApiError(404, "SESSION_NOT_FOUND", "授权会话不存在");
  if (session.device_status === "blocked") throw new ApiError(403, "DEVICE_BLOCKED", "该设备已在当前项目封禁");
  if (session.status !== "active" || session.device_status !== "trusted" || session.license_status !== "active") throw new ApiError(403, "SESSION_REVOKED", "授权已失效");
  if (session.license_expires_at && new Date(session.license_expires_at) <= new Date()) {
    await run("UPDATE licenses SET status = 'expired', updated_at = ? WHERE id = ?", now(), session.license_id);
    await run("UPDATE sessions SET status = 'revoked' WHERE license_id = ? AND status = 'active'", session.license_id);
    throw new ApiError(403, "LICENSE_EXPIRED", "卡密已过期");
  }
  return session;
}

export async function createChallenge(projectId: string, appId: string, installationId: string) {
  const nonce = randomNonce();
  const created = now();
  const expires = new Date(Date.now() + 5 * 60000).toISOString();
  await database().prepare("INSERT INTO challenges(id, project_id, app_id, installation_id, nonce, expires_at, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)")
    .bind(id("challenge"), projectId, appId, installationId, nonce, expires, created).run();
  return { nonce, expires_at: expires, server_time: Math.floor(Date.now() / 1000) };
}

function safeJson<T>(value: string, fallback: T): T { try { return JSON.parse(value) as T; } catch { return fallback; } }
