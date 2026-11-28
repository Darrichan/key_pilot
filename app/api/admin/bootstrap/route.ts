import { jsonError, projectIdsForUser, requireAdmin } from "@/lib/auth";
import { decryptLicenseCode } from "@/lib/crypto";
import { all, first } from "@/lib/database";
import { DeviceIsBlocked } from "@/lib/device-blocks";
import { ensureStarterData, projectSummary } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireAdmin(request);
    await ensureStarterData(user.userId);
    const projects = await projectSummary(user.userId);
    const projectIds = await projectIdsForUser(user.userId);
    if (!projectIds.length) return Response.json({ user, projects: [], licenses: [], devices: [], securityEvents: [], metrics: {} });
    const placeholders = projectIds.map(() => "?").join(",");
    const licenseRows = await all<Record<string, unknown>>(`SELECT l.id, l.plan_id, l.code_masked, l.code_ciphertext, p.name AS project, pl.name AS plan,
      COALESCE(d.name, '未绑定') AS device, l.expires_at AS expires, l.activated_at, l.remaining_uses, l.status
      FROM licenses l JOIN projects p ON p.id = l.project_id JOIN plans pl ON pl.id = l.plan_id
      LEFT JOIN devices d ON d.license_id = l.id WHERE l.project_id IN (${placeholders})
      ORDER BY l.created_at DESC LIMIT 100`, ...projectIds);
    const licenses = await Promise.all(licenseRows.map(async (license) => {
      const clearCode = await decryptLicenseCode(typeof license.code_ciphertext === "string" ? license.code_ciphertext : null);
      const safeLicense = { ...license };
      delete safeLicense.code_ciphertext;
      return { ...safeLicense, code: clearCode ?? license.code_masked, code_recoverable: Boolean(clearCode) };
    }));
    const devices = await all<Record<string, unknown>>(`SELECT d.id, d.name, d.installation_id, d.project_id, p.name AS project, d.platform, d.os_version,
      CASE WHEN ${DeviceIsBlocked} THEN 'blocked' ELSE d.status END AS risk, d.last_seen_at,
      CASE WHEN d.status != 'blocked' AND NOT ${DeviceIsBlocked}
        AND unixepoch(d.last_seen_at) >= unixepoch('now') - MAX(60, COALESCE(ps.heartbeat_seconds, 180) * 2)
        AND EXISTS(SELECT 1 FROM sessions s WHERE s.device_id = d.id AND s.status = 'active' AND s.expires_at > datetime('now'))
      THEN 1 ELSE 0 END AS online
      FROM devices d JOIN projects p ON p.id = d.project_id LEFT JOIN project_settings ps ON ps.project_id = d.project_id
      WHERE d.project_id IN (${placeholders}) ORDER BY d.last_seen_at DESC LIMIT 100`, ...projectIds);
    const blocks = await all<Record<string, unknown>>(`SELECT b.id, b.name, b.installation_id, b.project_id, p.name AS project,
      CASE WHEN EXISTS(SELECT 1 FROM devices d WHERE d.id = b.id) THEN '项目封禁记录' ELSE '绑定已移除' END AS platform,
      'blocked' AS risk, b.created_at AS last_seen_at, 0 AS online, 1 AS block_only
      FROM project_device_blocks b JOIN projects p ON p.id = b.project_id
      WHERE b.project_id IN (${placeholders}) ORDER BY b.created_at DESC`, ...projectIds);
    const displayed = new Set(devices.map((device) => device.id));
    devices.push(...blocks.filter((block) => !displayed.has(block.id)));
    const securityEvents = await all<Record<string, unknown>>(`SELECT e.id, e.level, e.title, e.detail, e.action, e.created_at, p.name AS project
      FROM security_events e JOIN projects p ON p.id = e.project_id WHERE e.project_id IN (${placeholders}) ORDER BY e.created_at DESC LIMIT 50`, ...projectIds);
    const metrics = await first<Record<string, unknown>>(`SELECT
      (SELECT COUNT(*) FROM licenses WHERE project_id IN (${placeholders}) AND status = 'active') AS active_licenses,
      (SELECT COUNT(*) FROM licenses WHERE project_id IN (${placeholders}) AND activated_at >= datetime('now','-1 day')) AS today_activations,
      (SELECT COUNT(*) FROM devices d LEFT JOIN project_settings ps ON ps.project_id = d.project_id
        WHERE d.project_id IN (${placeholders}) AND d.status != 'blocked' AND NOT ${DeviceIsBlocked}
        AND unixepoch(d.last_seen_at) >= unixepoch('now') - MAX(60, COALESCE(ps.heartbeat_seconds, 180) * 2)
        AND EXISTS(SELECT 1 FROM sessions s WHERE s.device_id = d.id AND s.status = 'active' AND s.expires_at > datetime('now'))) AS online_devices,
      (SELECT COUNT(*) FROM security_events WHERE project_id IN (${placeholders}) AND action = 'blocked' AND created_at >= datetime('now','-1 day')) AS risk_blocks`, ...projectIds, ...projectIds, ...projectIds, ...projectIds);
    return Response.json({ user, projects, licenses, devices, securityEvents, metrics });
  } catch (error) { return jsonError(error); }
}
