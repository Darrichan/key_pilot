import { env } from "cloudflare:workers";
import { ApiError } from "./auth";
import { verifyDeviceSignature, withinClockWindow } from "./crypto";
import { id, now, run } from "./database";
import { requireActiveProjectApp, requireTrustedSession, type ActiveSession } from "./license-api";

type CoreRequest = {
  project_id: string;
  app_id: string;
  session_id: string;
  timestamp: number;
  nonce: string;
  core_sha256: string;
  signature: string;
};

type Release = { entitlement: string; content_key: string };
type DeviceRelease = Release & { mode: "device"; issuer_pkcs8: string };
type ServerRelease = Release & { mode: "server"; package_secrets: string[]; argument_count: number };

const Identifier = /^[A-Za-z0-9_-]{1,128}$/;
export const Base64UrlPattern = /^[A-Za-z0-9_-]+$/;

export function decodeWinSeal(value: string) {
  if (!Base64UrlPattern.test(value) || value.length % 4 === 1) throw new Error("Invalid base64url");
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}

export function requireCoreRequest(value: unknown): CoreRequest {
  if (!value || typeof value !== "object") throw new ApiError(400, "REQUEST_INVALID", "核心请求格式无效");
  const body = value as Partial<CoreRequest>;
  if (![body.project_id, body.app_id, body.session_id].every((part) => typeof part === "string" && Identifier.test(part)) ||
      typeof body.timestamp !== "number" || !Number.isSafeInteger(body.timestamp) ||
      typeof body.nonce !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(body.nonce) ||
      typeof body.signature !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(body.signature) ||
      typeof body.core_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(body.core_sha256)) {
    throw new ApiError(400, "REQUEST_INVALID", "核心请求字段无效");
  }
  return body as CoreRequest;
}

export function findCoreRelease(body: CoreRequest, mode: "device"): DeviceRelease;
export function findCoreRelease(body: CoreRequest, mode: "server"): ServerRelease;
export function findCoreRelease(body: CoreRequest, mode: "device" | "server"): DeviceRelease | ServerRelease {
  if (mode === "device" && requiresCloudExecution(body.project_id)) {
    throw new ApiError(403, "CORE_MODE_MISMATCH", "该项目只允许云端执行");
  }
  const secret = env.WINSEAL_CORE_RELEASES;
  if (typeof secret !== "string" || !secret) throw new ApiError(503, "CORE_GRANTS_DISABLED", "当前服务未启用核心授权");
  let matches: Record<string, unknown>[];
  let serverOnly: boolean;
  try {
    const releases: unknown = JSON.parse(secret);
    if (!Array.isArray(releases)) throw new Error("Invalid releases");
    matches = releases.filter((row) => row?.project_id === body.project_id && row.app_id === body.app_id && row.core_sha256 === body.core_sha256);
    serverOnly = releases.some((row) => row?.mode === "server" && row.core_sha256 === body.core_sha256);
  } catch {
    throw new ApiError(503, "CORE_CONFIGURATION_INVALID", "核心发布配置无效");
  }
  if (!matches.length) throw new ApiError(403, "CORE_RELEASE_DENIED", "该核心版本未获授权");
  const [release] = matches;
  if (matches.length !== 1 || typeof release.entitlement !== "string" || !release.entitlement ||
      typeof release.content_key !== "string" || (release.mode !== undefined && release.mode !== "device" && release.mode !== "server")) {
    throw new ApiError(503, "CORE_CONFIGURATION_INVALID", "核心发布配置无效");
  }
  const releaseMode = release.mode ?? "device";
  if (releaseMode !== mode || (mode === "device" && serverOnly)) {
    throw new ApiError(403, "CORE_MODE_MISMATCH", "该核心版本不支持此调用方式");
  }
  if (releaseMode === "device" && typeof release.issuer_pkcs8 === "string") return { mode: "device", entitlement: release.entitlement, content_key: release.content_key, issuer_pkcs8: release.issuer_pkcs8 };
  if (releaseMode === "server" && Array.isArray(release.package_secrets) && release.package_secrets.length >= 1 &&
      release.package_secrets.length <= 3 && release.package_secrets.every((name) => typeof name === "string" && /^WINSEAL_PACKAGE_[A-Z0-9_]{1,72}$/.test(name)) &&
      typeof release.argument_count === "number" && Number.isInteger(release.argument_count) && release.argument_count >= 0 && release.argument_count <= 32) {
    return { mode: "server", entitlement: release.entitlement, content_key: release.content_key, package_secrets: release.package_secrets, argument_count: release.argument_count };
  }
  throw new ApiError(503, "CORE_CONFIGURATION_INVALID", "核心发布配置无效");
}

function requiresCloudExecution(projectId: string) {
  const policy = env.WINSEAL_CLOUD_ONLY_PROJECTS;
  if (policy === undefined) return false;
  try {
    const projects: unknown = typeof policy === "string" ? JSON.parse(policy) : null;
    if (Array.isArray(projects) && projects.every((value) => typeof value === "string" && Identifier.test(value))) {
      return projects.includes(projectId);
    }
  } catch {
    // Invalid policy fails closed for device grants.
  }
  throw new ApiError(503, "CORE_CONFIGURATION_INVALID", "云端专用项目配置无效");
}

export async function authenticateCoreRequest(body: CoreRequest, domain: string, signedFields: readonly string[]) {
  if (!withinClockWindow(body.timestamp, 120)) throw new ApiError(401, "TIMESTAMP_INVALID", "客户端时间与服务器偏差过大");
  const session = await requireTrustedSession(body.project_id, body.session_id);
  if (session.app_id !== body.app_id) throw new ApiError(403, "CORE_APP_MISMATCH", "会话与客户端不匹配");
  const canonical = [domain, body.project_id, body.app_id, body.session_id, body.timestamp, body.nonce, body.core_sha256, ...signedFields].join("\n");
  if (!await verifyDeviceSignature(JSON.parse(session.public_key_jwk), canonical, body.signature)) {
    throw new ApiError(401, "SIGNATURE_INVALID", "核心设备签名无效");
  }
  await requireActiveProjectApp(body.project_id, body.app_id);
  return session;
}

export function checkCoreAccess(session: ActiveSession, entitlement: string, timestamp: number) {
  const expires = Math.min(Date.parse(session.expires_at), Date.parse(session.lease_expires_at),
    session.license_expires_at ? Date.parse(session.license_expires_at) : Infinity);
  if (!Number.isFinite(expires) || expires <= timestamp * 1000) throw new ApiError(403, "CORE_SESSION_EXPIRED", "会话或授权租约已到期");
  const entitlements: unknown = JSON.parse(session.entitlements);
  if (session.plan_status !== "active" || !Array.isArray(entitlements) || !entitlements.includes(entitlement)) {
    throw new ApiError(403, "CORE_ENTITLEMENT_REQUIRED", "当前套餐未授权该核心版本");
  }
  return Math.floor(expires / 1000);
}

export async function consumeCoreNonce(session: ActiveSession, value: string) {
  const nonce = await run("INSERT OR IGNORE INTO request_nonces(id, project_id, nonce, created_at) VALUES(?, ?, ?, ?)",
    id("nonce"), session.project_id, value, now());
  if (nonce.meta.changes !== 1) throw new ApiError(409, "REQUEST_REPLAYED", "请求随机数已使用");
}
