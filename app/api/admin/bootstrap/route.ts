import { jsonError, projectIdsForUser, requireAdmin } from "@/lib/auth";
import { all, first } from "@/lib/database";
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
    const licenses = await all<Record<string, unknown>>(`SELECT l.id, l.code_masked AS code, p.name AS project, pl.name AS plan,
      COALESCE(d.name, '未绑定') AS device, l.expires_at AS expires, l.activated_at, l.remaining_uses, l.status
      FROM licenses l JOIN projects p ON p.id = l.project_id JOIN plans pl ON pl.id = l.plan_id
      LEFT JOIN devices d ON d.license_id = l.id WHERE l.project_id IN (${placeholders})
      ORDER BY l.created_at DESC LIMIT 100`, ...projectIds);
    const devices = await all<Record<string, unknown>>(`SELECT d.id, d.name, d.installation_id, p.name AS project, d.platform, d.os_version,
      d.status AS risk, d.last_seen_at FROM devices d JOIN projects p ON p.id = d.project_id
      WHERE d.project_id IN (${placeholders}) ORDER BY d.last_seen_at DESC LIMIT 100`, ...projectIds);
    const securityEvents = await all<Record<string, unknown>>(`SELECT e.id, e.level, e.title, e.detail, e.action, e.created_at, p.name AS project
      FROM security_events e JOIN projects p ON p.id = e.project_id WHERE e.project_id IN (${placeholders}) ORDER BY e.created_at DESC LIMIT 50`, ...projectIds);
    const metrics = await first<Record<string, unknown>>(`SELECT
      (SELECT COUNT(*) FROM licenses WHERE project_id IN (${placeholders}) AND status = 'active') AS active_licenses,
      (SELECT COUNT(*) FROM licenses WHERE project_id IN (${placeholders}) AND activated_at >= datetime('now','-1 day')) AS today_activations,
      (SELECT COUNT(*) FROM sessions WHERE project_id IN (${placeholders}) AND status = 'active' AND expires_at > datetime('now')) AS online_devices,
      (SELECT COUNT(*) FROM security_events WHERE project_id IN (${placeholders}) AND action = 'blocked' AND created_at >= datetime('now','-1 day')) AS risk_blocks`, ...projectIds, ...projectIds, ...projectIds, ...projectIds);
    return Response.json({ user, projects, licenses, devices, securityEvents, metrics });
  } catch (error) { return jsonError(error); }
}
