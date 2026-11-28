import { env } from "cloudflare:workers";

export type D1Row = Record<string, unknown>;

export function database(): D1Database {
  if (!env.DB) throw new Error("D1 binding DB is unavailable");
  return env.DB;
}

let initialization: Promise<void> | null = null;

export function ensureDatabase() {
  initialization ??= initializeDatabase();
  return initialization;
}

async function initializeDatabase() {
  const db = database();
  const statements = [
    `CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL, name TEXT NOT NULL, code TEXT NOT NULL, environment TEXT NOT NULL DEFAULT 'production', status TEXT NOT NULL DEFAULT 'active', color TEXT NOT NULL DEFAULT '#2764ff', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_owner_code ON projects(owner_user_id, code)`,
    `CREATE INDEX IF NOT EXISTS idx_projects_owner_status ON projects(owner_user_id, status)`,
    `CREATE TABLE IF NOT EXISTS project_members (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'viewer', created_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_project_members_project_user ON project_members(project_id, user_id)`,
    `CREATE TABLE IF NOT EXISTS apps (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, platform TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', min_version TEXT NOT NULL DEFAULT '1.0.0', latest_version TEXT NOT NULL DEFAULT '1.0.0', download_url TEXT, announcement TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_apps_project_id ON apps(project_id, id)`,
    `CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'duration', duration_days INTEGER, initial_uses INTEGER, max_devices INTEGER NOT NULL DEFAULT 1, entitlements TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_plans_project_status ON plans(project_id, status)`,
    `CREATE TABLE IF NOT EXISTS license_batches (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, plan_id TEXT NOT NULL, prefix TEXT NOT NULL, quantity INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_license_batches_project_created ON license_batches(project_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS licenses (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, plan_id TEXT NOT NULL, batch_id TEXT NOT NULL, code_hash TEXT NOT NULL, code_masked TEXT NOT NULL, code_ciphertext TEXT, status TEXT NOT NULL DEFAULT 'unused', activated_at TEXT, expires_at TEXT, remaining_uses INTEGER, max_devices INTEGER NOT NULL DEFAULT 1, note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_licenses_project_hash ON licenses(project_id, code_hash)`,
    `CREATE INDEX IF NOT EXISTS idx_licenses_project_status_created ON licenses(project_id, status, created_at)`,
    `CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, license_id TEXT NOT NULL, installation_id TEXT NOT NULL, name TEXT NOT NULL, public_key_jwk TEXT NOT NULL, fingerprint_hash TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'windows', os_version TEXT, status TEXT NOT NULL DEFAULT 'trusted', last_seen_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_license_installation ON devices(license_id, installation_id)`,
    `CREATE INDEX IF NOT EXISTS idx_devices_project_last_seen ON devices(project_id, last_seen_at)`,
    `CREATE TABLE IF NOT EXISTS project_device_blocks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, installation_id TEXT NOT NULL, key_x TEXT, key_y TEXT, name TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_device_blocks_installation ON project_device_blocks(project_id, installation_id)`,
    `CREATE INDEX IF NOT EXISTS idx_device_blocks_signing_key ON project_device_blocks(project_id, key_x, key_y)`,
    `INSERT OR IGNORE INTO project_device_blocks(id, project_id, installation_id, key_x, key_y, name, created_at)
      SELECT d.id, d.project_id, d.installation_id, json_extract(d.public_key_jwk, '$.x'),
        json_extract(d.public_key_jwk, '$.y'), d.name, d.updated_at
      FROM devices d JOIN projects p ON p.id = d.project_id WHERE d.status = 'blocked'`,
    `CREATE TABLE IF NOT EXISTS winseal_device_keys (device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE, public_key_spki TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, app_id TEXT NOT NULL, installation_id TEXT NOT NULL, nonce TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_challenges_nonce ON challenges(nonce)`,
    `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, app_id TEXT NOT NULL, license_id TEXT NOT NULL, device_id TEXT NOT NULL, token_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', expires_at TEXT NOT NULL, lease_expires_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, ip_address TEXT, created_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_token_id ON sessions(token_id)`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_project_status_seen ON sessions(project_id, status, last_seen_at)`,
    `UPDATE sessions SET status = 'revoked' WHERE status = 'active' AND EXISTS(
      SELECT 1 FROM devices d JOIN project_device_blocks b ON b.project_id = d.project_id
      WHERE d.id = sessions.device_id AND (b.installation_id = d.installation_id
        OR (b.key_x = json_extract(d.public_key_jwk, '$.x') AND b.key_y = json_extract(d.public_key_jwk, '$.y'))))`,
    `CREATE TABLE IF NOT EXISTS request_nonces (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, nonce TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_request_nonces_project_nonce ON request_nonces(project_id, nonce)`,
    `CREATE TABLE IF NOT EXISTS security_events (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, level TEXT NOT NULL, event_type TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, device_id TEXT, ip_address TEXT, action TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_security_events_project_created ON security_events(project_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS project_settings (project_id TEXT PRIMARY KEY, heartbeat_seconds INTEGER NOT NULL DEFAULT 180, lease_hours INTEGER NOT NULL DEFAULT 12, offline_grace_hours INTEGER NOT NULL DEFAULT 24, max_devices INTEGER NOT NULL DEFAULT 1, replay_protection INTEGER NOT NULL DEFAULT 1, auto_freeze_risk INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS signing_keys (id TEXT PRIMARY KEY, algorithm TEXT NOT NULL, public_jwk TEXT NOT NULL, private_jwk TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, project_id TEXT, action TEXT NOT NULL, resource_type TEXT NOT NULL, resource_id TEXT, detail TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_audit_logs_project_created ON audit_logs(project_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS rate_limits (id TEXT PRIMARY KEY, hits INTEGER NOT NULL DEFAULT 1, expires_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS admin_accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, password_iterations INTEGER NOT NULL, display_name TEXT NOT NULL DEFAULT '超级管理员', status TEXT NOT NULL DEFAULT 'active', last_login_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_accounts_username ON admin_accounts(username)`,
    `CREATE TABLE IF NOT EXISTS admin_sessions (id TEXT PRIMARY KEY, admin_id TEXT NOT NULL, token_hash TEXT NOT NULL, expires_at TEXT NOT NULL, ip_address TEXT, user_agent TEXT, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_sessions_token_hash ON admin_sessions(token_hash)`,
    `CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin_expiry ON admin_sessions(admin_id, expires_at)`,
  ];
  for (const sql of statements) await db.prepare(sql).run();
  const licenseColumns = await db.prepare("PRAGMA table_info(licenses)").all<{ name: string }>();
  if (!licenseColumns.results.some((column) => column.name === "code_ciphertext")) {
    try { await db.prepare("ALTER TABLE licenses ADD COLUMN code_ciphertext TEXT").run(); }
    catch (error) { if (!String(error).toLowerCase().includes("duplicate column")) throw error; }
  }
  await db.prepare("PRAGMA optimize").run();
}

export async function first<T extends D1Row>(sql: string, ...binds: unknown[]): Promise<T | null> {
  return (await database().prepare(sql).bind(...binds).first<T>()) ?? null;
}

export async function all<T extends D1Row>(sql: string, ...binds: unknown[]): Promise<T[]> {
  return (await database().prepare(sql).bind(...binds).all<T>()).results;
}

export async function run(sql: string, ...binds: unknown[]) {
  return database().prepare(sql).bind(...binds).run();
}

export function id(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

export function now() {
  return new Date().toISOString();
}

export async function audit(userId: string, projectId: string | null, action: string, resourceType: string, resourceId: string | null, detail: Record<string, unknown> = {}) {
  await prepareAudit(userId, projectId, action, resourceType, resourceId, detail).run();
}

export function prepareAudit(userId: string, projectId: string | null, action: string, resourceType: string, resourceId: string | null, detail: Record<string, unknown> = {}) {
  return database().prepare("INSERT INTO audit_logs(id, user_id, project_id, action, resource_type, resource_id, detail, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id("audit"), userId, projectId, action, resourceType, resourceId, JSON.stringify(detail), now());
}

export async function consumeRateLimit(key: string, limit: number, windowSeconds: number) {
  const bucket = Math.floor(Date.now() / 1000 / windowSeconds);
  const expires = new Date((bucket + 1) * windowSeconds * 1000).toISOString();
  const row = await database().prepare("INSERT INTO rate_limits(id, hits, expires_at) VALUES(?, 1, ?) ON CONFLICT(id) DO UPDATE SET hits = hits + 1 RETURNING hits")
    .bind(`${bucket}:${key}`, expires).first<{ hits: number }>();
  return Number(row?.hits ?? 1) <= limit;
}
