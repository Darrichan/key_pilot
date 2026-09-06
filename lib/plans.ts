import { database, id, now } from "./database";

export const DEFAULT_DURATION_PLANS = [
  { name: "专业版 · 天卡", durationDays: 1 },
  { name: "专业版 · 月卡", durationDays: 30 },
  { name: "专业版 · 年卡", durationDays: 365 },
] as const;

export async function ensureDefaultDurationPlans(projectId: string) {
  const timestamp = now();
  await database().batch(DEFAULT_DURATION_PLANS.map((plan) => database().prepare(`
    INSERT INTO plans(id, project_id, name, kind, duration_days, initial_uses, max_devices, entitlements, status, created_at, updated_at)
    SELECT ?, ?, ?, 'duration', ?, NULL, 1, '["CORE"]', 'active', ?, ?
    WHERE NOT EXISTS (
      SELECT 1 FROM plans WHERE project_id = ? AND kind = 'duration' AND duration_days = ?
    )
  `).bind(id("plan"), projectId, plan.name, plan.durationDays, timestamp, timestamp, projectId, plan.durationDays)));
}
