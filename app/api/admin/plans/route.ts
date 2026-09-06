import { ApiError, jsonError, requireAdmin, requireProjectRole } from "@/lib/auth";
import { all, audit, id, now, run } from "@/lib/database";
import { ensureDefaultDurationPlans } from "@/lib/plans";

export async function GET(request: Request) {
  try {
    const user = await requireAdmin(request); const projectId = new URL(request.url).searchParams.get("project_id");
    if (!projectId) throw new ApiError(400, "PROJECT_REQUIRED", "缺少项目ID");
    await requireProjectRole(user.userId, projectId);
    await ensureDefaultDurationPlans(projectId);
    return Response.json({ plans: await all("SELECT id, name, kind, duration_days, initial_uses, max_devices, entitlements, status FROM plans WHERE project_id = ? ORDER BY created_at", projectId) });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireAdmin(request); const body = await request.json() as { project_id?: string; name?: string; kind?: "duration" | "usage" | "permanent"; duration_days?: number; initial_uses?: number; max_devices?: number; entitlements?: string[] };
    if (!body.project_id || !body.name?.trim()) throw new ApiError(400, "VALIDATION_ERROR", "项目ID和套餐名称不能为空");
    await requireProjectRole(user.userId, body.project_id, ["owner", "admin"]);
    const planId = id("plan"), timestamp = now(), kind = body.kind ?? "duration";
    await run("INSERT INTO plans(id, project_id, name, kind, duration_days, initial_uses, max_devices, entitlements, status, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)", planId, body.project_id, body.name.trim(), kind, kind === "duration" ? Math.max(1, Number(body.duration_days ?? 30)) : null, kind === "usage" ? Math.max(1, Number(body.initial_uses ?? 100)) : null, Math.max(1, Number(body.max_devices ?? 1)), JSON.stringify(body.entitlements ?? ["CORE"]), timestamp, timestamp);
    await audit(user.userId, body.project_id, "plan.create", "plan", planId, { name: body.name, kind });
    return Response.json({ plan: { id: planId, name: body.name, kind } }, { status: 201 });
  } catch (error) { return jsonError(error); }
}

export async function PUT(request: Request) {
  try {
    const user = await requireAdmin(request); const body = await request.json() as { project_id?: string; plan_id?: string; status?: string; max_devices?: number; entitlements?: string[] };
    if (!body.project_id || !body.plan_id) throw new ApiError(400, "VALIDATION_ERROR", "缺少项目ID或套餐ID");
    await requireProjectRole(user.userId, body.project_id, ["owner", "admin"]);
    await run("UPDATE plans SET status = COALESCE(?, status), max_devices = COALESCE(?, max_devices), entitlements = COALESCE(?, entitlements), updated_at = ? WHERE id = ? AND project_id = ?", body.status ?? null, body.max_devices ?? null, body.entitlements ? JSON.stringify(body.entitlements) : null, now(), body.plan_id, body.project_id);
    await audit(user.userId, body.project_id, "plan.update", "plan", body.plan_id, body as Record<string, unknown>);
    return Response.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
