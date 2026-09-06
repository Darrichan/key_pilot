import { env } from "cloudflare:workers";
import { first, id, now, run } from "./database";

export function randomCode(prefix: string) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const blocks = Array.from({ length: 3 }, (_, block) => Array.from({ length: 4 }, (_, offset) => alphabet[bytes[block * 4 + offset] % alphabet.length]).join(""));
  return `${prefix.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8)}-${blocks.join("-")}`;
}

export function randomPrefix(length = 4) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export function maskCode(code: string) {
  const parts = code.split("-");
  return parts.length > 2 ? `${parts[0]}-${parts[1]}-••••-${parts.at(-1)}` : `${code.slice(0, 5)}••••${code.slice(-4)}`;
}

export async function hashLicense(projectId: string, code: string) {
  return sha256(`${projectId}:${code.trim().toUpperCase()}`);
}

export async function encryptLicenseCode(code: string) {
  const key = await licenseStorageKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(code));
  return `v1.${base64url(iv)}.${base64url(new Uint8Array(encrypted))}`;
}

export async function decryptLicenseCode(payload: string | null | undefined) {
  if (!payload) return null;
  try {
    const [version, iv, encrypted] = payload.split(".");
    if (version !== "v1" || !iv || !encrypted) return null;
    const key = await licenseStorageKey();
    const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64url(iv) }, key, fromBase64url(encrypted));
    return new TextDecoder().decode(clear);
  } catch { return null; }
}

export async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return hex(new Uint8Array(digest));
}

export function randomNonce(bytes = 24) {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function withinClockWindow(timestamp: number, seconds = 300) {
  return Number.isFinite(timestamp) && Math.abs(Date.now() - timestamp * 1000) <= seconds * 1000;
}

export async function verifyDeviceSignature(publicJwk: JsonWebKey, message: string, signature: string) {
  try {
    const key = await crypto.subtle.importKey("jwk", publicJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromBase64url(signature), new TextEncoder().encode(message));
  } catch { return false; }
}

type SigningRow = { id: string; public_jwk: string; private_jwk: string };

export async function getSigningKey(): Promise<SigningRow> {
  const existing = await first<SigningRow>("SELECT id, public_jwk, private_jwk FROM signing_keys WHERE status = 'active' ORDER BY created_at DESC LIMIT 1");
  if (existing) return existing;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const keyId = id("key");
  try { await run("INSERT INTO signing_keys(id, algorithm, public_jwk, private_jwk, status, created_at) VALUES(?, 'ES256', ?, ?, 'active', ?)", keyId, JSON.stringify(publicJwk), JSON.stringify(privateJwk), now()); }
  catch {
    const raced = await first<SigningRow>("SELECT id, public_jwk, private_jwk FROM signing_keys WHERE status = 'active' ORDER BY created_at DESC LIMIT 1");
    if (raced) return raced;
    throw new Error("无法初始化服务端签名密钥");
  }
  return { id: keyId, public_jwk: JSON.stringify(publicJwk), private_jwk: JSON.stringify(privateJwk) };
}

export async function signLease(payload: Record<string, unknown>) {
  const signing = await getSigningKey();
  const header = base64url(new TextEncoder().encode(JSON.stringify({ alg: "ES256", typ: "KPL", kid: signing.id })));
  const body = base64url(new TextEncoder().encode(JSON.stringify(payload)));
  const privateKey = await crypto.subtle.importKey("jwk", JSON.parse(signing.private_jwk), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, new TextEncoder().encode(`${header}.${body}`));
  return { token: `${header}.${body}.${base64url(new Uint8Array(signature))}`, keyId: signing.id, publicKey: JSON.parse(signing.public_jwk) as JsonWebKey };
}

function hex(bytes: Uint8Array) { return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(""); }
function base64url(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, ""); }
function fromBase64url(value: string) { const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4); return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0)); }

let storageKeyPromise: Promise<CryptoKey> | null = null;
async function licenseStorageKey() {
  if (storageKeyPromise) return storageKeyPromise;
  const encoded = typeof env.LICENSE_STORAGE_KEY === "string" ? env.LICENSE_STORAGE_KEY : "";
  const bytes = encoded ? fromBase64url(encoded) : new Uint8Array();
  if (bytes.length !== 32) throw new Error("LICENSE_STORAGE_KEY must be a 32-byte Base64URL secret");
  storageKeyPromise = crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  return storageKeyPromise;
}
