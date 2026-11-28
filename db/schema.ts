import { integer, sqliteTable, text, uniqueIndex, index } from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
};

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id").notNull(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  environment: text("environment").notNull().default("production"),
  status: text("status").notNull().default("active"),
  color: text("color").notNull().default("#2764ff"),
  ...timestamps,
}, (table) => [
  uniqueIndex("idx_projects_owner_code").on(table.ownerUserId, table.code),
  index("idx_projects_owner_status").on(table.ownerUserId, table.status),
]);

export const projectMembers = sqliteTable("project_members", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  userId: text("user_id").notNull(),
  role: text("role").notNull().default("viewer"),
  createdAt: text("created_at").notNull(),
}, (table) => [uniqueIndex("idx_project_members_project_user").on(table.projectId, table.userId)]);

export const apps = sqliteTable("apps", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  name: text("name").notNull(),
  platform: text("platform").notNull(),
  status: text("status").notNull().default("active"),
  minVersion: text("min_version").notNull().default("1.0.0"),
  latestVersion: text("latest_version").notNull().default("1.0.0"),
  downloadUrl: text("download_url"),
  announcement: text("announcement"),
  ...timestamps,
}, (table) => [uniqueIndex("idx_apps_project_id").on(table.projectId, table.id)]);

export const plans = sqliteTable("plans", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("duration"),
  durationDays: integer("duration_days"),
  initialUses: integer("initial_uses"),
  maxDevices: integer("max_devices").notNull().default(1),
  entitlements: text("entitlements").notNull().default("[]"),
  status: text("status").notNull().default("active"),
  ...timestamps,
}, (table) => [index("idx_plans_project_status").on(table.projectId, table.status)]);

export const licenseBatches = sqliteTable("license_batches", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  planId: text("plan_id").notNull(),
  prefix: text("prefix").notNull(),
  quantity: integer("quantity").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_license_batches_project_created").on(table.projectId, table.createdAt)]);

export const licenses = sqliteTable("licenses", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  planId: text("plan_id").notNull(),
  batchId: text("batch_id").notNull(),
  codeHash: text("code_hash").notNull(),
  codeMasked: text("code_masked").notNull(),
  codeCiphertext: text("code_ciphertext"),
  status: text("status").notNull().default("unused"),
  activatedAt: text("activated_at"),
  expiresAt: text("expires_at"),
  remainingUses: integer("remaining_uses"),
  maxDevices: integer("max_devices").notNull().default(1),
  note: text("note"),
  ...timestamps,
}, (table) => [
  uniqueIndex("idx_licenses_project_hash").on(table.projectId, table.codeHash),
  index("idx_licenses_project_status_created").on(table.projectId, table.status, table.createdAt),
]);

export const devices = sqliteTable("devices", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  licenseId: text("license_id").notNull(),
  installationId: text("installation_id").notNull(),
  name: text("name").notNull(),
  publicKeyJwk: text("public_key_jwk").notNull(),
  fingerprintHash: text("fingerprint_hash").notNull(),
  platform: text("platform").notNull().default("windows"),
  osVersion: text("os_version"),
  status: text("status").notNull().default("trusted"),
  lastSeenAt: text("last_seen_at").notNull(),
  ...timestamps,
}, (table) => [
  uniqueIndex("idx_devices_license_installation").on(table.licenseId, table.installationId),
  index("idx_devices_project_last_seen").on(table.projectId, table.lastSeenAt),
]);

export const projectDeviceBlocks = sqliteTable("project_device_blocks", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  installationId: text("installation_id").notNull(),
  keyX: text("key_x"),
  keyY: text("key_y"),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("idx_device_blocks_installation").on(table.projectId, table.installationId),
  index("idx_device_blocks_signing_key").on(table.projectId, table.keyX, table.keyY),
]);

export const challenges = sqliteTable("challenges", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  appId: text("app_id").notNull(),
  installationId: text("installation_id").notNull(),
  nonce: text("nonce").notNull(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
  createdAt: text("created_at").notNull(),
}, (table) => [uniqueIndex("idx_challenges_nonce").on(table.nonce)]);

export const winsealDeviceKeys = sqliteTable("winseal_device_keys", {
  deviceId: text("device_id").primaryKey().references(() => devices.id, { onDelete: "cascade" }),
  publicKeySpki: text("public_key_spki").notNull(),
  createdAt: text("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  appId: text("app_id").notNull(),
  licenseId: text("license_id").notNull(),
  deviceId: text("device_id").notNull(),
  tokenId: text("token_id").notNull(),
  status: text("status").notNull().default("active"),
  expiresAt: text("expires_at").notNull(),
  leaseExpiresAt: text("lease_expires_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
  ipAddress: text("ip_address"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  uniqueIndex("idx_sessions_token_id").on(table.tokenId),
  index("idx_sessions_project_status_seen").on(table.projectId, table.status, table.lastSeenAt),
]);

export const requestNonces = sqliteTable("request_nonces", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  nonce: text("nonce").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [uniqueIndex("idx_request_nonces_project_nonce").on(table.projectId, table.nonce)]);

export const securityEvents = sqliteTable("security_events", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  level: text("level").notNull(),
  eventType: text("event_type").notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  deviceId: text("device_id"),
  ipAddress: text("ip_address"),
  action: text("action").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_security_events_project_created").on(table.projectId, table.createdAt)]);

export const projectSettings = sqliteTable("project_settings", {
  projectId: text("project_id").primaryKey(),
  heartbeatSeconds: integer("heartbeat_seconds").notNull().default(180),
  leaseHours: integer("lease_hours").notNull().default(12),
  offlineGraceHours: integer("offline_grace_hours").notNull().default(24),
  maxDevices: integer("max_devices").notNull().default(1),
  replayProtection: integer("replay_protection", { mode: "boolean" }).notNull().default(true),
  autoFreezeRisk: integer("auto_freeze_risk", { mode: "boolean" }).notNull().default(true),
  updatedAt: text("updated_at").notNull(),
});

export const signingKeys = sqliteTable("signing_keys", {
  id: text("id").primaryKey(),
  algorithm: text("algorithm").notNull(),
  publicJwk: text("public_jwk").notNull(),
  privateJwk: text("private_jwk").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(),
});

export const auditLogs = sqliteTable("audit_logs", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  projectId: text("project_id"),
  action: text("action").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: text("resource_id"),
  detail: text("detail").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [index("idx_audit_logs_project_created").on(table.projectId, table.createdAt)]);

export const rateLimits = sqliteTable("rate_limits", {
  id: text("id").primaryKey(),
  hits: integer("hits").notNull().default(1),
  expiresAt: text("expires_at").notNull(),
});

export const adminAccounts = sqliteTable("admin_accounts", {
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  passwordIterations: integer("password_iterations").notNull(),
  displayName: text("display_name").notNull().default("超级管理员"),
  status: text("status").notNull().default("active"),
  lastLoginAt: text("last_login_at"),
  ...timestamps,
}, (table) => [uniqueIndex("idx_admin_accounts_username").on(table.username)]);

export const adminSessions = sqliteTable("admin_sessions", {
  id: text("id").primaryKey(),
  adminId: text("admin_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: text("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
}, (table) => [
  uniqueIndex("idx_admin_sessions_token_hash").on(table.tokenHash),
  index("idx_admin_sessions_admin_expiry").on(table.adminId, table.expiresAt),
]);
