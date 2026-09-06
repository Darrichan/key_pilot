import { all, database, first, id, now } from "./database";
import { encryptLicenseCode, hashLicense, maskCode } from "./crypto";

const colors = ["#2764ff", "#7c4dff", "#0ca678"];

export async function ensureStarterData(userId: string) {
  const existing = await first<{ count: number }>("SELECT COUNT(*) AS count FROM projects WHERE owner_user_id = ?", userId);
  if (Number(existing?.count ?? 0) > 0) return;

  const timestamp = now();
  const seeds = [
    { name: "星图数据助手", code: "STAR-DESK", platform: "windows-wpf", plan: "专业版 · 年卡", prefix: "STAR", duration: 365 },
    { name: "灵犀自动化", code: "LINGXI-AUTO", platform: "windows-wpf", plan: "团队版 · 年卡", prefix: "LXAU", duration: 365 },
    { name: "Lua 工具箱", code: "LUA-TOOLS", platform: "lua", plan: "开发者 · 次数卡", prefix: "LUA", duration: null },
  ];

  for (let index = 0; index < seeds.length; index++) {
    const seed = seeds[index];
    const projectId = id("prj");
    const appId = id("app");
    const planId = id("plan");
    const batchId = id("batch");
    const projectStatements = [
      database().prepare("INSERT INTO projects(id, owner_user_id, name, code, environment, status, color, created_at, updated_at) VALUES(?, ?, ?, ?, ?, 'active', ?, ?, ?)").bind(projectId, userId, seed.name, seed.code, index === 2 ? "testing" : "production", colors[index], timestamp, timestamp),
      database().prepare("INSERT INTO apps(id, project_id, name, platform, status, min_version, latest_version, created_at, updated_at) VALUES(?, ?, ?, ?, 'active', '1.0.0', '2.4.0', ?, ?)").bind(appId, projectId, `${seed.name}客户端`, seed.platform, timestamp, timestamp),
      database().prepare("INSERT INTO plans(id, project_id, name, kind, duration_days, initial_uses, max_devices, entitlements, status, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, 1, ?, 'active', ?, ?)").bind(planId, projectId, seed.plan, seed.duration ? "duration" : "usage", seed.duration, seed.duration ? null : 1000, JSON.stringify(["CORE", "EXPORT", "UPDATE"]), timestamp, timestamp),
      database().prepare("INSERT INTO license_batches(id, project_id, plan_id, prefix, quantity, created_by, created_at) VALUES(?, ?, ?, ?, 4, ?, ?)").bind(batchId, projectId, planId, seed.prefix, userId, timestamp),
      database().prepare("INSERT INTO project_settings(project_id, heartbeat_seconds, lease_hours, offline_grace_hours, max_devices, replay_protection, auto_freeze_risk, updated_at) VALUES(?, 180, 12, 24, 1, 1, 1, ?)").bind(projectId, timestamp),
    ];
    await database().batch(projectStatements);

    const codes = ["8K7M-Q2LX-A4HT", "3P9D-M6WR-C7VN", "5C2N-R8EV-B3JX", "2B6H-W9TN-F4QK"];
    for (let card = 0; card < codes.length; card++) {
      const code = `${seed.prefix}-${codes[card]}`;
      const licenseId = id("lic");
      const status = card === 1 ? "unused" : card === 3 ? "frozen" : "active";
      const expires = status === "active" && seed.duration ? new Date(Date.now() + (card === 2 ? 7 : 300) * 86400000).toISOString() : null;
      await database().prepare("INSERT INTO licenses(id, project_id, plan_id, batch_id, code_hash, code_masked, code_ciphertext, status, activated_at, expires_at, remaining_uses, max_devices, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)")
        .bind(licenseId, projectId, planId, batchId, await hashLicense(projectId, code), maskCode(code), await encryptLicenseCode(code), status, status === "active" ? timestamp : null, expires, seed.duration ? null : 368, timestamp, timestamp).run();
      if (status === "active") {
        const deviceId = id("dev");
        await database().prepare("INSERT INTO devices(id, project_id, license_id, installation_id, name, public_key_jwk, fingerprint_hash, platform, os_version, status, last_seen_at, created_at, updated_at) VALUES(?, ?, ?, ?, ?, '{}', ?, ?, ?, 'trusted', ?, ?, ?)")
          .bind(deviceId, projectId, licenseId, `install-${index}-${card}`, card === 0 ? "DESKTOP-7F2A" : `WIN-DEV-${index}${card}`, `demo-fingerprint-${index}-${card}`, seed.platform, "Windows 11", timestamp, timestamp, timestamp).run();
      }
    }
    await database().prepare("INSERT INTO security_events(id, project_id, level, event_type, title, detail, action, created_at) VALUES(?, ?, ?, 'signature_failure', '签名校验连续失败', '演示设备连续提交了无效签名', 'blocked', ?)")
      .bind(id("evt"), projectId, index === 0 ? "high" : "medium", timestamp).run();
  }
}

export async function projectSummary(userId: string) {
  return all<Record<string, unknown>>(`SELECT p.id, p.name, p.code, p.environment, p.status, p.color,
    (SELECT COUNT(*) FROM apps a WHERE a.project_id = p.id) AS apps,
    (SELECT id FROM apps a WHERE a.project_id = p.id ORDER BY created_at LIMIT 1) AS default_app_id,
    (SELECT COUNT(*) FROM licenses l WHERE l.project_id = p.id) AS licenses
    FROM projects p WHERE p.owner_user_id = ? OR EXISTS(SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = ?)
    ORDER BY p.created_at ASC`, userId, userId);
}
