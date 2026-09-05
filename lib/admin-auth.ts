import { env } from "cloudflare:workers";
import { consumeRateLimit, first, id, now, run } from "./database";

export const ADMIN_SESSION_COOKIE = "keypilot_admin_session";
const PASSWORD_ITERATIONS = 210_000;
const SESSION_HOURS = 12;

export type AdminAccount = {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  password_salt: string;
  password_iterations: number;
  status: string;
};

export async function loginAdmin(request: Request, usernameInput: string, password: string) {
  const username = usernameInput.trim().toLowerCase();
  if (!username || username.length > 64 || !password || password.length > 256) return null;

  const ipAddress = clientIp(request);
  await run("DELETE FROM rate_limits WHERE expires_at < ?", now());
  if (!(await consumeRateLimit(`admin-login:${ipAddress}:${username}`, 6, 900))) {
    return { limited: true as const };
  }

  let account = await first<AdminAccount>("SELECT * FROM admin_accounts WHERE username = ?", username);
  if (!account) account = await provisionInitialAdmin(username, password);
  if (!account || account.status !== "active") return null;

  const candidateHash = await derivePasswordHash(password, account.password_salt, account.password_iterations);
  if (!constantTimeEqual(candidateHash, account.password_hash)) return null;

  const token = randomToken(32);
  const tokenHash = await digest(token);
  const timestamp = now();
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000).toISOString();
  await run("DELETE FROM admin_sessions WHERE expires_at < ?", timestamp);
  await run(
    "INSERT INTO admin_sessions(id, admin_id, token_hash, expires_at, ip_address, user_agent, created_at, last_seen_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
    id("admin_session"), account.id, tokenHash, expiresAt, ipAddress, request.headers.get("user-agent"), timestamp, timestamp,
  );
  await run("UPDATE admin_accounts SET last_login_at = ?, updated_at = ? WHERE id = ?", timestamp, timestamp, account.id);
  return { limited: false as const, account, token, expiresAt };
}

export async function adminFromSession(request: Request) {
  const token = cookieValue(request, ADMIN_SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await digest(token);
  const account = await first<AdminAccount & { session_id: string; expires_at: string }>(`SELECT a.*, s.id AS session_id, s.expires_at
    FROM admin_sessions s JOIN admin_accounts a ON a.id = s.admin_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND a.status = 'active'`, tokenHash, now());
  if (!account) return null;
  await run("UPDATE admin_sessions SET last_seen_at = ? WHERE id = ?", now(), account.session_id);
  return account;
}

export async function logoutAdmin(request: Request) {
  const token = cookieValue(request, ADMIN_SESSION_COOKIE);
  if (token) await run("DELETE FROM admin_sessions WHERE token_hash = ?", await digest(token));
}

export function sessionCookie(token: string, request: Request) {
  const secure = new URL(request.url).hostname !== "localhost" && new URL(request.url).hostname !== "127.0.0.1";
  return `${ADMIN_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${secure ? "; Secure" : ""}`;
}

export function clearSessionCookie(request: Request) {
  const secure = new URL(request.url).hostname !== "localhost" && new URL(request.url).hostname !== "127.0.0.1";
  return `${ADMIN_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function assertSameOrigin(request: Request) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return;
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  const protocol = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
  if (!origin || origin !== `${protocol}://${host}`) throw new Error("INVALID_ORIGIN");
}

async function provisionInitialAdmin(username: string, password: string) {
  const initialUsername = environmentValue("ADMIN_USERNAME")?.trim().toLowerCase() ?? "admin";
  const initialPassword = environmentValue("ADMIN_INITIAL_PASSWORD");
  if (!initialPassword || username !== initialUsername || !constantTimeEqual(password, initialPassword)) return null;
  const salt = randomToken(24);
  const passwordHash = await derivePasswordHash(password, salt, PASSWORD_ITERATIONS);
  const timestamp = now();
  const accountId = environmentValue("ADMIN_USER_ID")?.trim() || "selfhost-admin";
  try {
    await run("INSERT INTO admin_accounts(id, username, password_hash, password_salt, password_iterations, display_name, status, created_at, updated_at) VALUES(?, ?, ?, ?, ?, '超级管理员', 'active', ?, ?)", accountId, username, passwordHash, salt, PASSWORD_ITERATIONS, timestamp, timestamp);
  } catch {
    // Another first login may have provisioned the same account concurrently.
  }
  return first<AdminAccount>("SELECT * FROM admin_accounts WHERE username = ?", username);
}

async function derivePasswordHash(password: string, salt: string, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations }, key, 256);
  return base64Url(new Uint8Array(bits));
}

async function digest(value: string) {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

function randomToken(length: number) {
  return base64Url(crypto.getRandomValues(new Uint8Array(length)));
}

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function constantTimeEqual(left: string, right: string) {
  const length = Math.max(left.length, right.length);
  let mismatch = left.length ^ right.length;
  for (let index = 0; index < length; index += 1) mismatch |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  return mismatch === 0;
}

function cookieValue(request: Request, name: string) {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

function clientIp(request: Request) {
  return request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

function environmentValue(key: string) {
  const value = env[key];
  return typeof value === "string" ? value : undefined;
}
