import { ApiError } from "./auth";
import { consumeRateLimit, first, now, run } from "./database";
import { requireTrustedSession } from "./license-api";
import { authenticateCoreRequest, Base64UrlPattern, checkCoreAccess, consumeCoreNonce, decodeWinSeal, findCoreRelease, requireCoreRequest } from "./winseal-access";

const MaximumLeaseSeconds = 300;

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function importDevice(encoded: string) {
  try {
    const spki = decodeWinSeal(encoded);
    const key = await crypto.subtle.importKey("spki", spki, { name: "RSA-OAEP", hash: "SHA-256" }, true, ["encrypt"]);
    if ((key.algorithm as RsaHashedKeyAlgorithm).modulusLength !== 2048 ||
        encode(new Uint8Array(await crypto.subtle.exportKey("spki", key))) !== encoded) throw new Error("Invalid RSA key");
    return key;
  } catch {
    throw new ApiError(400, "CORE_DEVICE_KEY_INVALID", "设备加密公钥须为规范编码的 RSA-2048 SPKI");
  }
}

async function makeCard(release: { core_sha256: string; content_key: string; issuer_pkcs8: string }, recipient: CryptoKey, expires: number) {
  const card = new Uint8Array(368);
  card.set(new TextEncoder().encode("WSCARD1\0"));
  new DataView(card.buffer).setBigUint64(8, BigInt(expires), true);
  for (let index = 0; index < 32; ++index) card[16 + index] = Number.parseInt(release.core_sha256.slice(index * 2, index * 2 + 2), 16);
  const key = decodeWinSeal(release.content_key);
  try {
    if (key.length !== 32) throw new Error("Invalid content key");
    const issuer = decodeWinSeal(release.issuer_pkcs8);
    const signer = await crypto.subtle.importKey("pkcs8", issuer, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
      .finally(() => issuer.fill(0));
    const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, recipient, key));
    card.set(wrapped, 48);
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer, card.subarray(0, 304));
    card.set(new Uint8Array(signature), 304);
    return encode(card);
  } finally {
    key.fill(0);
  }
}

export async function issueWinSealGrant(value: unknown) {
  const body = requireCoreRequest(value);
  const { device_public_key: devicePublicKey } = value as { device_public_key?: unknown };
  if (typeof devicePublicKey !== "string" || devicePublicKey.length > 1024 || !Base64UrlPattern.test(devicePublicKey)) {
    throw new ApiError(400, "REQUEST_INVALID", "核心授权设备公钥无效");
  }
  const session = await authenticateCoreRequest(body, "KEYPILOT-WINSEAL-GRANT-V1", [devicePublicKey]);
  const release = findCoreRelease(body, "device");
  checkCoreAccess(session, release.entitlement, Math.floor(Date.now() / 1000));
  if (!await consumeRateLimit(`winseal:${session.id}`, 20, 60)) throw new ApiError(429, "RATE_LIMITED", "核心授权请求过于频繁");
  await consumeCoreNonce(session, body.nonce);

  const recipient = await importDevice(devicePublicKey);
  await run("INSERT INTO winseal_device_keys(device_id, public_key_spki, created_at) VALUES(?, ?, ?) ON CONFLICT(device_id) DO NOTHING",
    session.device_id, devicePublicKey, now());
  const binding = await first<{ public_key_spki: string }>("SELECT public_key_spki FROM winseal_device_keys WHERE device_id = ?", session.device_id);
  if (binding?.public_key_spki !== devicePublicKey) throw new ApiError(403, "CORE_DEVICE_KEY_MISMATCH", "设备已绑定另一把核心解密公钥");

  const current = await requireTrustedSession(body.project_id, body.session_id);
  const issuedAt = Math.floor(Date.now() / 1000);
  const expires = Math.min(issuedAt + MaximumLeaseSeconds, checkCoreAccess(current, release.entitlement, issuedAt));
  if (expires <= issuedAt) throw new ApiError(403, "CORE_SESSION_EXPIRED", "剩余授权时间不足");
  const card = await makeCard({ ...release, core_sha256: body.core_sha256 }, recipient, expires);
  return { card, core_sha256: body.core_sha256, expires_at: new Date(expires * 1000).toISOString(), server_time: issuedAt };
}
