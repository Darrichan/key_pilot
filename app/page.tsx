"use client";

import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";

type NavKey = "overview" | "projects" | "licenses" | "devices" | "openapi" | "logs" | "security" | "settings";

type Project = {
  id: string;
  name: string;
  code: string;
  apps: number;
  licenses: number;
  status: "运行中" | "测试中" | "已停用";
  environment: "production" | "testing";
  color: string;
  appId?: string;
};

type LicenseRow = {
  id?: string;
  planId?: string;
  code: string;
  codeRecoverable?: boolean;
  project: string;
  plan: string;
  device: string;
  expires: string;
  expiresAt?: string | null;
  remainingUses?: number | null;
  activatedAt?: string;
  status: "已激活" | "未激活" | "即将到期" | "已冻结";
};

type DeviceRow = { id?: string; name: string; owner?: string; project: string; os: string; seen: string; risk: string; online: boolean };
type SecurityRow = { id?: string; level: string; title: string; meta: string; time: string; action: string };
type AuditLogRow = { id: string; action: string; resourceType: string; resourceId?: string | null; resourceLabel: string; operator: string; detail: Record<string, unknown>; createdAt: string };
type MetricValues = { activeLicenses: number; todayActivations: number; onlineDevices: number; riskBlocks: number };
type ProjectSettings = { heartbeat_seconds: number; lease_hours: number; offline_grace_hours: number; max_devices: number; replay_protection: number; auto_freeze_risk: number };
type PlanRow = { id: string; name: string; kind: string; status: string; duration_days?: number | null; initial_uses?: number | null; max_devices: number };
type PendingConfirmation =
  | { kind: "license"; row: LicenseRow; action: "revoke" }
  | { kind: "licenses"; rows: LicenseRow[]; action: "revoke" }
  | { kind: "device"; row: DeviceRow; action: "unbind" }
  | { kind: "project-status"; project: Project; nextStatus: "active" | "disabled" }
  | { kind: "projects"; projects: Project[]; action: "disable" };

type SelectOption = { value: string; label: string; disabled?: boolean };

function CustomSelect({ name, id, value, defaultValue = "", options, disabled = false, placeholder = "请选择", ariaLabel, onChange, compact = false }: {
  name?: string;
  id?: string;
  value?: string;
  defaultValue?: string;
  options: SelectOption[];
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  onChange?: (value: string) => void;
  compact?: boolean;
}) {
  const [internalValue, setInternalValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const generatedId = useId();
  const currentValue = value ?? internalValue;
  const selected = options.find((option) => option.value === currentValue);
  const listId = `${generatedId}-listbox`;

  useEffect(() => {
    function closeOnOutsideClick(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, []);

  function choose(nextValue: string) {
    if (value === undefined) setInternalValue(nextValue);
    onChange?.(nextValue);
    setOpen(false);
  }

  return <div ref={rootRef} className={`custom-select ${compact ? "compact" : ""} ${open ? "open" : ""} ${disabled ? "disabled" : ""}`}>
    {name && <input type="hidden" name={name} value={currentValue} />}
    <button id={id} type="button" className="custom-select-trigger" role="combobox" aria-controls={listId} aria-expanded={open} aria-haspopup="listbox" aria-label={ariaLabel} disabled={disabled} onClick={() => setOpen((current) => !current)} onKeyDown={(event) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); }
    }}>
      <span>{selected?.label ?? placeholder}</span><i aria-hidden="true">⌄</i>
    </button>
    {open && <div id={listId} className="custom-select-menu" role="listbox">
      {options.map((option) => <button key={option.value} type="button" role="option" aria-selected={option.value === currentValue} className={option.value === currentValue ? "selected" : ""} disabled={option.disabled} onClick={() => choose(option.value)}>{option.label}<span aria-hidden="true">{option.value === currentValue ? "✓" : ""}</span></button>)}
    </div>}
  </div>;
}

const environmentOptions: SelectOption[] = [
  { value: "testing", label: "测试环境" },
  { value: "production", label: "正式环境" },
];

const navItems: { key: NavKey; label: string; icon: string }[] = [
  { key: "overview", label: "概览", icon: "⌂" },
  { key: "projects", label: "项目中心", icon: "◫" },
  { key: "licenses", label: "卡密管理", icon: "⌁" },
  { key: "devices", label: "设备与会话", icon: "▣" },
  { key: "openapi", label: "OpenAPI", icon: "〈〉" },
  { key: "logs", label: "操作日志", icon: "≡" },
  { key: "security", label: "安全中心", icon: "◇" },
  { key: "settings", label: "系统设置", icon: "⚙" },
];

type ApiEndpointDoc = {
  method: "GET" | "POST";
  path: string;
  title: string;
  desc: string;
  auth: string;
  signature: string;
  errors: string[];
};

const endpoints: ApiEndpointDoc[] = [
  { method: "POST", path: "/session/challenge", title: "获取一次性挑战", desc: "激活或打开会话前先获取 nonce", auth: "项目 + 客户端", signature: "无需签名；nonce 5 分钟后失效且只能使用一次", errors: ["REQUEST_INVALID", "APP_NOT_FOUND", "APP_DISABLED", "RATE_LIMITED"] },
  { method: "POST", path: "/licenses/activate", title: "激活卡密", desc: "核销卡密并绑定设备 P-256 公钥", auth: "卡密 + 设备签名", signature: "project_id\\napp_id\\ninstallation_id\\nchallenge_nonce\\ntimestamp", errors: ["LICENSE_NOT_FOUND", "SIGNATURE_INVALID", "DEVICE_LIMIT_REACHED", "APP_VERSION_BLOCKED"] },
  { method: "POST", path: "/session/open", title: "打开授权会话", desc: "已绑定设备重新登录并获取租约", auth: "设备签名", signature: "project_id\\napp_id\\ninstallation_id\\nchallenge_nonce\\ntimestamp", errors: ["DEVICE_NOT_BOUND", "SIGNATURE_INVALID", "LICENSE_UNAVAILABLE", "TIMESTAMP_INVALID"] },
  { method: "POST", path: "/session/heartbeat", title: "续签授权租约", desc: "同步卡密状态、风控和服务端时间", auth: "会话 + 设备签名", signature: "session_id\\ntimestamp\\nrequest_nonce", errors: ["SESSION_NOT_FOUND", "SESSION_REVOKED", "REQUEST_REPLAYED", "RATE_LIMITED"] },
  { method: "POST", path: "/entitlements", title: "读取功能权限", desc: "返回当前套餐可用的功能代码", auth: "会话 + 设备签名", signature: "session_id\\ntimestamp\\nrequest_nonce", errors: ["SESSION_NOT_FOUND", "SESSION_REVOKED", "SIGNATURE_INVALID", "REQUEST_REPLAYED"] },
  { method: "POST", path: "/usage/consume", title: "扣减次数", desc: "原子扣减次数卡的剩余用量", auth: "会话 + 设备签名", signature: "session_id\\ntimestamp\\nrequest_nonce", errors: ["LICENSE_NOT_USAGE_BASED", "USAGE_INSUFFICIENT", "REQUEST_REPLAYED"] },
  { method: "POST", path: "/session/close", title: "关闭会话", desc: "主动退出并立即撤销当前会话", auth: "会话 + 设备签名", signature: "session_id\\ntimestamp\\nrequest_nonce", errors: ["SESSION_NOT_FOUND", "SIGNATURE_INVALID", "REQUEST_REPLAYED"] },
  { method: "GET", path: "/releases/latest", title: "检查客户端更新", desc: "返回最低版本、最新版本和下载地址", auth: "项目 + 客户端", signature: "无需签名；使用 query string 传入 ID", errors: ["REQUEST_INVALID", "PROJECT_NOT_FOUND", "APP_NOT_FOUND"] },
  { method: "GET", path: "/keys/current", title: "获取服务端公钥", desc: "获取验证 ES256 授权租约的公钥", auth: "公开", signature: "无需签名；公钥可本地缓存 5 分钟", errors: ["INTERNAL_ERROR"] },
];

const pageTitles: Record<NavKey, [string, string]> = {
  overview: ["运行概览", "掌握所有项目的授权状态与风险变化"],
  projects: ["项目中心", "隔离管理每个产品的客户端、套餐和授权策略"],
  licenses: ["卡密管理", "生成、查询和控制全项目卡密生命周期"],
  devices: ["设备与会话", "查看在线状态、绑定设备与授权租约"],
  openapi: ["OpenAPI", "使用统一协议接入 C#、Lua 和其他语言"],
  logs: ["操作日志", "查看当前项目和卡密的真实后台操作记录"],
  security: ["安全中心", "识别共享、重放、篡改与异常设备"],
  settings: ["系统设置", "配置平台默认策略与后台安全选项"],
};

function StatusBadge({ status }: { status: string }) {
  const tone = status === "已激活" || status === "运行中" || status === "可信" || status === "已阻断" || status === "在线"
    ? "success"
    : status === "已冻结" || status === "已停用" || status === "已封禁" || status === "高"
      ? "danger"
      : status === "未激活" || status === "离线"
        ? "neutral"
        : "warning";
  return <span className={`badge badge-${tone}`}>{status}</span>;
}

function pendingTitle(pending: PendingConfirmation) {
  if (pending.kind === "license") return "确认作废卡密";
  if (pending.kind === "licenses") return "确认批量作废";
  if (pending.kind === "project-status") return "确认停用项目";
  if (pending.kind === "projects") return "确认批量停用项目";
  return "确认解绑设备";
}

function pendingName(pending: PendingConfirmation) {
  if (pending.kind === "license") return pending.row.code;
  if (pending.kind === "licenses") return `${pending.rows.length} 张卡密`;
  if (pending.kind === "project-status") return pending.project.name;
  if (pending.kind === "projects") return `${pending.projects.length} 个项目`;
  return pending.row.name;
}

function pendingDescription(pending: PendingConfirmation) {
  if (pending.kind === "license") return "作废后该卡密及现有在线会话将立即失效。";
  if (pending.kind === "licenses") return "作废后所选卡密及其现有会话会立即失效，此操作不可恢复。";
  if (pending.kind === "project-status") return "停用项目会撤销该项目的全部在线会话，客户端将无法继续取得授权。";
  if (pending.kind === "projects") return "批量停用会撤销所选项目的全部在线会话，但不会删除项目或卡密，之后仍可重新启用。";
  return "解绑后该设备的所有在线会话会被撤销，需要重新激活才能使用。";
}

export default function Home() {
  const [activeNav, setActiveNav] = useState<NavKey>("overview");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [licenses, setLicenses] = useState<LicenseRow[]>([]);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [modal, setModal] = useState<"project" | "batch" | null>(null);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [plansLoading, setPlansLoading] = useState(false);
  const [batchPlanId, setBatchPlanId] = useState("");
  const [batchMaxDevices, setBatchMaxDevices] = useState(1);
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([]);
  const [licensePlanTarget, setLicensePlanTarget] = useState<LicenseRow | null>(null);
  const [licensePlanId, setLicensePlanId] = useState("");
  const [expiryTarget, setExpiryTarget] = useState<LicenseRow | null>(null);
  const [expiryDate, setExpiryDate] = useState("");
  const [expiryPermanent, setExpiryPermanent] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [editTarget, setEditTarget] = useState<Project | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [toast, setToast] = useState("");
  const [query, setQuery] = useState("");
  const [licenseFilter, setLicenseFilter] = useState("全部");
  const [deviceRows, setDeviceRows] = useState<DeviceRow[]>([]);
  const [eventRows, setEventRows] = useState<SecurityRow[]>([]);
  const [auditRows, setAuditRows] = useState<AuditLogRow[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");
  const [metrics, setMetrics] = useState<MetricValues>({ activeLicenses: 0, todayActivations: 0, onlineDevices: 0, riskBlocks: 0 });
  const [loading, setLoading] = useState(true);
  const [contentLoading, setContentLoading] = useState("");
  const [busyLabel, setBusyLabel] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [adminUser, setAdminUser] = useState({ displayName: "超级管理员", email: "admin@keypilot.local" });
  const searchRef = useRef<HTMLInputElement>(null);
  const currentProject = projects.find((project) => project.id === projectId) ?? projects[0];
  const currentProjectName = currentProject?.name ?? "";
  const [title, subtitle] = pageTitles[activeNav];

  const filteredLicenses = useMemo(() => licenses.filter((item) => {
    const matchesQuery = `${item.code}${item.project}${item.plan}${item.device}`.toLowerCase().includes(query.toLowerCase());
    return item.project === currentProjectName && matchesQuery && (licenseFilter === "全部" || item.status === licenseFilter);
  }), [licenses, query, licenseFilter, currentProjectName]);

  const currentDevices = useMemo(() => deviceRows.filter((item) => item.project === currentProjectName), [deviceRows, currentProjectName]);
  const currentEvents = useMemo(() => eventRows.filter((item) => item.meta.includes(currentProjectName)), [eventRows, currentProjectName]);
  const alertCount = eventRows.filter((item) => item.level === "高" || item.level === "中").length;

  useEffect(() => {
    function handleKeyboard(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") {
        setMobileMenu(false); setModal(null); setGeneratedCodes([]); setDeleteTarget(null); setEditTarget(null); setLicensePlanTarget(null); setExpiryTarget(null); setPendingConfirmation(null);
      }
    }
    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  }, []);

  function applyDashboardData(body: Record<string, any>) {
    const nextProjects: Project[] = body.projects.map((project: Record<string, unknown>) => ({
      id: String(project.id), name: String(project.name), code: String(project.code), apps: Number(project.apps), licenses: Number(project.licenses),
      status: project.status === "disabled" ? "已停用" : project.environment === "testing" ? "测试中" : "运行中", environment: project.environment === "production" ? "production" : "testing", color: String(project.color), appId: String(project.default_app_id || ""),
    }));
    const nextLicenses: LicenseRow[] = body.licenses.map((item: Record<string, unknown>) => ({
      id: String(item.id), planId: String(item.plan_id), code: String(item.code), codeRecoverable: Boolean(item.code_recoverable), project: String(item.project), plan: String(item.plan), device: String(item.device),
      expiresAt: item.expires ? String(item.expires) : null, remainingUses: item.remaining_uses == null ? null : Number(item.remaining_uses),
      expires: formatExpiry(item.expires, item.remaining_uses, item.activated_at), activatedAt: item.activated_at ? String(item.activated_at) : undefined, status: licenseStatus(String(item.status)),
    }));
    const nextDevices: DeviceRow[] = body.devices.map((item: Record<string, unknown>) => ({
      id: String(item.id), name: String(item.name), owner: String(item.installation_id), project: String(item.project),
      os: String(item.os_version || item.platform), seen: relativeTime(String(item.last_seen_at)), risk: item.risk === "trusted" ? "可信" : item.risk === "blocked" ? "已封禁" : "观察", online: Boolean(Number(item.online)),
    }));
    const nextEvents: SecurityRow[] = body.securityEvents.map((item: Record<string, unknown>) => ({
      id: String(item.id), level: item.level === "high" ? "高" : item.level === "medium" ? "中" : "低", title: String(item.title),
      meta: `${item.project} · ${item.detail}`, time: relativeTime(String(item.created_at)), action: actionText(String(item.action)),
    }));
    setProjects(nextProjects);
    if (nextProjects.length) setProjectId((existing) => nextProjects.some((item) => item.id === existing) ? existing : nextProjects[0].id);
    setLicenses(nextLicenses); setDeviceRows(nextDevices); setEventRows(nextEvents);
    setMetrics({ activeLicenses: Number(body.metrics?.active_licenses ?? 0), todayActivations: Number(body.metrics?.today_activations ?? 0), onlineDevices: Number(body.metrics?.online_devices ?? 0), riskBlocks: Number(body.metrics?.risk_blocks ?? 0) });
    setAdminUser({ displayName: String(body.user?.displayName || "超级管理员"), email: String(body.user?.email || "admin@keypilot.local") });
    setAuthReady(true);
  }

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/bootstrap", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (response.status === 401) {
          window.location.replace(`/login?return_to=${encodeURIComponent(window.location.pathname + window.location.search)}`);
          return null;
        }
        if (!response.ok) throw new Error(body.message || "无法读取后台数据");
        return body;
      })
      .then((body) => {
        if (!alive || !body) return;
        applyDashboardData(body);
      })
      .catch((error) => setLoadError(error instanceof Error ? error.message : "后台数据加载失败"))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (activeNav === "logs" && projectId) void loadAuditLogs(projectId);
  }, [activeNav, projectId]);

  async function loadAuditLogs(targetProjectId: string) {
    setAuditLoading(true); setAuditError("");
    try {
      const response = await fetch(`/api/admin/audit?project_id=${encodeURIComponent(targetProjectId)}&limit=200`, { cache: "no-store" });
      const body = await response.json();
      if (response.status === 401) { window.location.replace(`/login?return_to=${encodeURIComponent(window.location.pathname + window.location.search)}`); return; }
      if (!response.ok) throw new Error(body.message || "操作日志加载失败");
      setAuditRows((body.logs ?? []).map((item: Record<string, unknown>) => ({
        id: String(item.id), action: String(item.action), resourceType: String(item.resource_type), resourceId: item.resource_id ? String(item.resource_id) : null,
        resourceLabel: String(item.resource_label || item.resource_id || "当前项目"), operator: String(item.operator || item.user_id || "管理员"),
        detail: parseAuditDetail(item.detail), createdAt: String(item.created_at),
      })));
    } catch (error) { setAuditError(error instanceof Error ? error.message : "操作日志加载失败"); }
    finally { setAuditLoading(false); }
  }

  async function refreshDashboard(key: NavKey) {
    const labels: Record<NavKey, string> = { overview: "正在刷新概览", projects: "正在加载项目", licenses: "正在获取卡密", devices: "正在获取设备", openapi: "", logs: "", security: "正在获取安全事件", settings: "" };
    if (!labels[key]) return;
    setContentLoading(labels[key]);
    try {
      const response = await fetch("/api/admin/bootstrap", { cache: "no-store" });
      const body = await response.json();
      if (response.status === 401) { window.location.replace(`/login?return_to=${encodeURIComponent(window.location.pathname + window.location.search)}`); return; }
      if (!response.ok) throw new Error(body.message || "无法读取后台数据");
      applyDashboardData(body);
    } catch (error) { showToast(error instanceof Error ? error.message : "数据加载失败"); }
    finally { setContentLoading(""); }
  }

  function switchNav(key: NavKey) {
    setActiveNav(key);
    setMobileMenu(false);
    setQuery("");
    void refreshDashboard(key);
  }

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  async function openBatchModal() {
    if (!currentProject) return;
    setModal("batch"); setGeneratedCodes([]); setPlansLoading(true); setPlans([]); setBatchPlanId(""); setBatchMaxDevices(1);
    try {
      const response = await fetch(`/api/admin/plans?project_id=${encodeURIComponent(currentProject.id)}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "套餐加载失败");
      setPlans((body.plans ?? []).map((plan: Record<string, unknown>) => ({ id: String(plan.id), name: String(plan.name), kind: String(plan.kind), status: String(plan.status), duration_days: plan.duration_days == null ? null : Number(plan.duration_days), initial_uses: plan.initial_uses == null ? null : Number(plan.initial_uses), max_devices: Number(plan.max_devices ?? 1) })).filter((plan: PlanRow) => plan.status === "active"));
    } catch (error) { showToast(error instanceof Error ? error.message : "套餐加载失败"); }
    finally { setPlansLoading(false); }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") || "新项目");
    const code = String(form.get("code") || "NEW-PROJECT").toUpperCase();
    setBusyLabel("正在创建项目");
    try {
      const response = await fetch("/api/admin/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, code, environment: form.get("environment") === "production" ? "production" : "testing" }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "创建项目失败");
      const project: Project = { ...body.project, status: body.project.environment === "production" ? "运行中" : "测试中", environment: body.project.environment === "production" ? "production" : "testing", appId: body.app_id };
      setProjects((items) => [...items, project]); setProjectId(project.id); setModal(null); setActiveNav("projects"); showToast(`项目「${name}」已创建`);
    } catch (error) { showToast(error instanceof Error ? error.message : "创建项目失败"); }
    finally { setBusyLabel(""); }
  }

  async function generateBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = Number(form.get("amount") || 100);
    const planId = String(form.get("plan_id") || "");
    const selectedPlan = plans.find((item) => item.id === planId);
    const plan = selectedPlan?.name;
    if (!planId || !plan || !selectedPlan) { showToast("请选择有效的授权套餐"); return; }
    setBusyLabel("正在生成卡密");
    try {
      const response = await fetch("/api/admin/licenses/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project_id: currentProject.id, plan_id: planId, amount, prefix: form.get("prefix"), max_devices: Number(form.get("max_devices") || 1) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "生成卡密失败");
      const codes: string[] = Array.isArray(body.codes) ? body.codes.map(String) : [];
      const generated: LicenseRow[] = body.licenses.map((item: { id: string; code: string }) => ({ id: item.id, planId, code: item.code, codeRecoverable: true, project: currentProject.name, plan, device: "未绑定", expires: formatExpiry(null, selectedPlan.initial_uses, null), expiresAt: null, remainingUses: selectedPlan.initial_uses ?? null, status: "未激活" }));
      setLicenses((items) => [...generated, ...items]);
      setGeneratedCodes(codes);
      showToast(`已生成 ${codes.length} 张卡密，请复制保存`);
    } catch (error) { showToast(error instanceof Error ? error.message : "生成卡密失败"); }
    finally { setBusyLabel(""); }
  }

  async function copyGeneratedCodes() {
    try {
      await navigator.clipboard.writeText(generatedCodes.join("\n"));
      showToast(`已复制 ${generatedCodes.length} 张卡密`);
    } catch { showToast("复制失败，请手动选择卡密内容"); }
  }

  async function copyLicenseCode(row: LicenseRow) {
    if (!row.codeRecoverable) { showToast("这张历史卡密只保存了哈希，无法恢复明文"); return; }
    try { await navigator.clipboard.writeText(row.code); showToast("卡密已复制"); }
    catch { showToast("复制失败，请手动选择卡密"); }
  }

  function closeMainModal() {
    setGeneratedCodes([]);
    setModal(null);
  }

  async function openLicensePlanEditor(row: LicenseRow) {
    if (!row.id || !currentProject) return;
    setLicensePlanTarget(row); setLicensePlanId(row.planId ?? ""); setPlansLoading(true); setPlans([]);
    try {
      const response = await fetch(`/api/admin/plans?project_id=${encodeURIComponent(currentProject.id)}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "套餐加载失败");
      const availablePlans: PlanRow[] = (body.plans ?? []).map((plan: Record<string, unknown>) => ({ id: String(plan.id), name: String(plan.name), kind: String(plan.kind), status: String(plan.status), duration_days: plan.duration_days == null ? null : Number(plan.duration_days), initial_uses: plan.initial_uses == null ? null : Number(plan.initial_uses), max_devices: Number(plan.max_devices ?? 1) })).filter((plan: PlanRow) => plan.status === "active");
      setPlans(availablePlans);
      setLicensePlanId((current) => availablePlans.some((plan) => plan.id === current) ? current : availablePlans.find((plan) => plan.name === row.plan)?.id ?? "");
    } catch (error) { showToast(error instanceof Error ? error.message : "套餐加载失败"); }
    finally { setPlansLoading(false); }
  }

  async function saveLicensePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!licensePlanTarget?.id || !licensePlanId) { showToast("请选择有效套餐"); return; }
    const selectedPlan = plans.find((plan) => plan.id === licensePlanId);
    if (!selectedPlan) { showToast("请选择有效套餐"); return; }
    setBusyLabel("正在更新卡密套餐");
    try {
      const response = await fetch("/api/admin/licenses/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ license_id: licensePlanTarget.id, action: "change_plan", plan_id: licensePlanId }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "套餐更新失败");
      setLicenses((items) => items.map((item) => item.id === licensePlanTarget.id ? { ...item, planId: body.plan.id, plan: body.plan.name, expiresAt: body.license.expires_at, remainingUses: body.license.remaining_uses, expires: formatExpiry(body.license.expires_at, body.license.remaining_uses, item.activatedAt) } : item));
      setLicensePlanTarget(null);
      showToast(`卡密套餐已改为「${selectedPlan.name}」`);
    } catch (error) { showToast(error instanceof Error ? error.message : "套餐更新失败"); }
    finally { setBusyLabel(""); }
  }

  function openExpiryEditor(row: LicenseRow) {
    const currentDate = row.expiresAt ? new Date(row.expiresAt) : null;
    const fallback = new Date(Date.now() + 30 * 86400000);
    setExpiryTarget(row);
    setExpiryDate(formatDateInput(currentDate && !Number.isNaN(currentDate.getTime()) ? currentDate : fallback));
    setExpiryPermanent(false);
  }

  async function saveLicenseExpiry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!expiryTarget?.id) return;
    if (!expiryPermanent && !expiryDate) { showToast("请选择到期日期"); return; }
    const expiresAt = expiryPermanent ? null : new Date(`${expiryDate}T23:59:59+08:00`).toISOString();
    setBusyLabel("正在更新到期时间");
    try {
      const response = await fetch("/api/admin/licenses/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ license_id: expiryTarget.id, action: "set_expiry", expires_at: expiresAt }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "到期时间更新失败");
      setLicenses((items) => items.map((item) => item.id === expiryTarget.id ? {
        ...item,
        expiresAt: body.license.expires_at,
        expires: formatExpiry(body.license.expires_at, item.remainingUses, item.activatedAt),
        status: licenseStatus(String(body.license.status)),
      } : item));
      setExpiryTarget(null);
      showToast(expiryPermanent ? "卡密已设为永久有效" : `卡密到期时间已改为 ${expiryDate}`);
    } catch (error) { showToast(error instanceof Error ? error.message : "到期时间更新失败"); }
    finally { setBusyLabel(""); }
  }

  async function changeLicense(row: LicenseRow, action: "freeze" | "unfreeze" | "revoke") {
    if (!row.id) return;
    setBusyLabel(action === "unfreeze" ? "正在解冻卡密" : action === "freeze" ? "正在冻结卡密" : "正在作废卡密");
    try {
      const response = await fetch("/api/admin/licenses/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ license_id: row.id, action }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.message || "操作失败");
      setLicenses((items) => items.map((item) => item.id === row.id ? { ...item, status: action === "unfreeze" ? "已激活" : "已冻结" } : item));
      showToast(action === "freeze" ? "卡密已冻结并吊销在线会话" : action === "unfreeze" ? "卡密已恢复" : "卡密已作废");
    } catch (error) { showToast(error instanceof Error ? error.message : "卡密操作失败"); }
    finally { setBusyLabel(""); }
  }

  async function bulkChangeLicenses(rows: LicenseRow[], action: "freeze" | "unfreeze" | "revoke") {
    const available = rows.filter((row) => row.id && (action === "freeze" ? row.status !== "已冻结" : action === "unfreeze" ? row.status === "已冻结" : true));
    const actionName = action === "freeze" ? "冻结" : action === "unfreeze" ? "解冻" : "作废";
    if (!available.length) { showToast(`所选卡密无需${actionName}`); return; }
    setBusyLabel(`正在${actionName} ${available.length} 张卡密`);
    try {
      for (const row of available) {
        const response = await fetch("/api/admin/licenses/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ license_id: row.id, action }) });
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || `卡密 ${row.code} ${actionName}失败`);
      }
      const ids = new Set(available.map((row) => row.id));
      setLicenses((items) => items.map((item) => ids.has(item.id) ? { ...item, status: action === "unfreeze" ? "已激活" : "已冻结" } : item));
      showToast(`已${actionName} ${available.length} 张卡密`);
    } catch (error) { showToast(error instanceof Error ? error.message : `批量${actionName}失败`); }
    finally { setBusyLabel(""); }
  }

  async function updateProject(project: Project, updates: { name?: string; environment?: "production" | "testing"; status?: "active" | "disabled" }) {
    setBusyLabel("正在更新项目");
    try {
      const response = await fetch("/api/admin/projects", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ project_id: project.id, ...updates }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "项目更新失败");
      setProjects((items) => items.map((item) => item.id === project.id ? {
        ...item, ...updates,
        status: updates.status === "disabled" ? "已停用" : updates.status === "active" || (updates.environment && item.status !== "已停用") ? (updates.environment ?? item.environment) === "production" ? "运行中" : "测试中" : item.status,
      } : item));
      setEditTarget(null);
      showToast("项目设置已更新");
    } catch (error) { showToast(error instanceof Error ? error.message : "项目更新失败"); }
    finally { setBusyLabel(""); }
  }

  async function bulkChangeProjects(selectedProjects: Project[], action: "enable" | "disable") {
    if (!selectedProjects.length) return;
    const actionName = action === "enable" ? "启用" : "停用";
    setBusyLabel(`正在批量${actionName} ${selectedProjects.length} 个项目`);
    try {
      const response = await fetch("/api/admin/projects/bulk", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project_ids: selectedProjects.map((project) => project.id), action }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || `批量${actionName}失败`);
      const ids = new Set(selectedProjects.map((project) => project.id));
      setProjects((items) => items.map((item) => ids.has(item.id) ? { ...item, status: action === "disable" ? "已停用" : item.environment === "production" ? "运行中" : "测试中" } : item));
      showToast(`已批量${actionName} ${selectedProjects.length} 个项目`);
    } catch (error) { showToast(error instanceof Error ? error.message : `批量${actionName}失败`); }
    finally { setBusyLabel(""); }
  }

  function editProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editTarget) return;
    const form = new FormData(event.currentTarget);
    void updateProject(editTarget, { name: String(form.get("name") || editTarget.name), environment: form.get("environment") === "production" ? "production" : "testing" });
  }

  async function changeDevice(row: DeviceRow, action: "block" | "unblock" | "unbind" | "logout") {
    if (!row.id) return;
    setBusyLabel(action === "unbind" ? "正在解绑设备" : action === "logout" ? "正在下线设备" : action === "block" ? "正在封禁设备" : "正在解除封禁");
    try {
      const response = await fetch("/api/admin/devices/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ device_id: row.id, action }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.message || "设备操作失败");
      if (action === "unbind") setDeviceRows((items) => items.filter((item) => item.id !== row.id));
      else if (action === "block" || action === "unblock") setDeviceRows((items) => items.map((item) => item.id === row.id ? { ...item, risk: action === "block" ? "已封禁" : "可信", online: action === "block" ? false : item.online } : item));
      else if (action === "logout") setDeviceRows((items) => items.map((item) => item.id === row.id ? { ...item, online: false } : item));
      showToast(action === "unbind" ? "设备已解绑" : action === "logout" ? "设备已强制下线" : action === "block" ? "设备已封禁" : "设备已解除封禁");
    } catch (error) { showToast(error instanceof Error ? error.message : "设备操作失败"); }
    finally { setBusyLabel(""); }
  }

  async function deleteProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deleteTarget) return;
    setBusyLabel("正在删除项目");
    try {
      const response = await fetch("/api/admin/projects", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ project_id: deleteTarget.id, confirmation_code: deleteConfirmation }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "删除项目失败");
      const remaining = projects.filter((item) => item.id !== deleteTarget.id);
      setProjects(remaining);
      if (projectId === deleteTarget.id && remaining.length) setProjectId(remaining[0].id);
      setLicenses((items) => items.filter((item) => item.project !== deleteTarget.name));
      setDeviceRows((items) => items.filter((item) => item.project !== deleteTarget.name));
      setEventRows((items) => items.filter((item) => !item.meta.includes(deleteTarget.name)));
      setDeleteTarget(null); setDeleteConfirmation(""); showToast(`项目「${deleteTarget.name}」已删除`);
    } catch (error) { showToast(error instanceof Error ? error.message : "删除项目失败"); }
    finally { setBusyLabel(""); }
  }

  function confirmPendingAction() {
    if (!pendingConfirmation) return;
    const pending = pendingConfirmation;
    setPendingConfirmation(null);
    if (pending.kind === "license") void changeLicense(pending.row, pending.action);
    else if (pending.kind === "licenses") void bulkChangeLicenses(pending.rows, pending.action);
    else if (pending.kind === "projects") void bulkChangeProjects(pending.projects, pending.action);
    else if (pending.kind === "project-status") void updateProject(pending.project, { status: pending.nextStatus });
    else void changeDevice(pending.row, pending.action);
  }

  async function logout() {
    setBusyLabel("正在退出登录");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("退出失败");
      window.location.replace("/login");
    } catch (error) { showToast(error instanceof Error ? error.message : "退出失败"); setBusyLabel(""); }
  }

  if (!authReady) {
    return <main className="auth-state"><div className="auth-state-card"><div className="brand-mark"><span>K</span></div>{loading ? <><span className="auth-spinner"/><strong>正在验证管理员会话</strong><small>请稍候…</small></> : <><strong>后台暂时无法加载</strong><small>{loadError}</small><button onClick={() => window.location.reload()}>重新尝试</button></>}</div></main>;
  }

  if (!currentProject) {
    return <main className="auth-state"><div className="auth-state-card"><div className="brand-mark"><span>K</span></div><strong>暂无可用项目</strong><small>服务器没有返回项目数据，请刷新后重试。</small><button onClick={() => window.location.reload()}>重新加载</button></div></main>;
  }

  const navigation = (
    <>
      <div className="brand">
        <div className="brand-mark"><span> K </span></div>
        <div><strong>KeyPilot</strong><small>授权中心</small></div>
      </div>
      <nav className="nav-list" aria-label="主导航">
        <p className="nav-caption">工作台</p>
        {navItems.slice(0, 6).map((item) => (
          <button key={item.key} className={activeNav === item.key ? "active" : ""} onClick={() => switchNav(item.key)}>
            <span className="nav-icon">{item.icon}</span><span>{item.label}</span>
          </button>
        ))}
        <p className="nav-caption nav-caption-spaced">平台</p>
        {navItems.slice(6).map((item) => (
          <button key={item.key} className={activeNav === item.key ? "active" : ""} onClick={() => switchNav(item.key)}>
            <span className="nav-icon">{item.icon}</span><span>{item.label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-status">
        <span className="service-dot" />
        <div><strong>服务连接正常</strong><small>后台接口已连接</small></div>
      </div>
      <div className="profile">
        <div className="avatar">管</div>
        <div><strong>{adminUser.displayName}</strong><small>{adminUser.email}</small></div>
        <button className="logout-button" onClick={logout} aria-label="退出登录" title="退出登录">退出</button>
      </div>
    </>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">{navigation}</aside>
      {mobileMenu && <div className="mobile-overlay" onClick={() => setMobileMenu(false)} />}
      <aside className={`mobile-drawer ${mobileMenu ? "open" : ""}`}>
        <button className="drawer-close" onClick={() => setMobileMenu(false)} aria-label="关闭菜单">×</button>
        {navigation}
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="menu-button" onClick={() => setMobileMenu(true)} aria-label="打开导航">☰</button>
          <div className="project-switch">
            <span className="project-dot" style={{ background: currentProject.color }} />
            <label htmlFor="project-select">当前项目</label>
            <CustomSelect id="project-select" compact value={projectId} ariaLabel="切换当前项目" options={projects.map((project) => ({ value: project.id, label: project.name }))} onChange={(value) => { setProjectId(value); setQuery(""); void refreshDashboard(activeNav); }} />
          </div>
          <div className="top-actions">
            <div className="global-search"><span>⌕</span><input ref={searchRef} aria-label="搜索卡密" placeholder="搜索卡密..." value={query} onChange={(event) => { const value = event.target.value; if (value && activeNav !== "licenses") { setActiveNav("licenses"); void refreshDashboard("licenses"); } setQuery(value); }} /><kbd>⌘ K</kbd></div>
            <button className="icon-button" aria-label="帮助" title="打开接口文档" onClick={() => switchNav("openapi")}>?</button>
            <button className="icon-button notification" aria-label="通知" title="查看安全事件" onClick={() => switchNav("security")}>♢{alertCount > 0 && <i />}</button>
          </div>
        </header>

        <div className="page-wrap">
          <section className="page-heading">
            <div><span className="eyebrow">{currentProject.code} · {currentProject.status} {loading ? "· 正在同步" : "· 已同步"}</span><h1>{title}</h1><p>{subtitle}</p></div>
            <div className="heading-actions">
              {(activeNav === "overview" || activeNav === "licenses") && <button className="button secondary" disabled={!filteredLicenses.length} onClick={() => { downloadLicenseReport(filteredLicenses, `${currentProject.code}-licenses.csv`); showToast("当前项目报表已导出"); }}>导出报表</button>}
              {activeNav === "projects" && <button className="button primary" onClick={() => setModal("project")}>+ 创建项目</button>}
              {(activeNav === "overview" || activeNav === "licenses") && <button className="button primary" onClick={() => void openBatchModal()}>+ 生成卡密</button>}
              {(activeNav === "devices" || activeNav === "security") && <button className="button primary" onClick={() => void refreshDashboard(activeNav)}>刷新数据</button>}
              {activeNav === "logs" && <button className="button primary" disabled={auditLoading} onClick={() => void loadAuditLogs(currentProject.id)}>{auditLoading ? "正在刷新…" : "刷新日志"}</button>}
            </div>
          </section>

          {contentLoading ? <section className="panel content-loading" aria-live="polite"><span className="auth-spinner"/><strong>{contentLoading}</strong><small>正在从服务器接口读取最新数据…</small></section> : <>
            {activeNav === "overview" && <Overview onNavigate={switchNav} metrics={metrics} rows={filteredLicenses} />}
            {activeNav === "projects" && <ProjectsView projects={projects} onCreate={() => setModal("project")} onSelect={(id) => { setProjectId(id); setActiveNav("overview"); void refreshDashboard("overview"); }} onEdit={setEditTarget} onToggle={(project) => project.status === "已停用" ? void updateProject(project, { status: "active" }) : setPendingConfirmation({ kind: "project-status", project, nextStatus: "disabled" })} onBulkAction={(selectedProjects, action) => action === "disable" ? setPendingConfirmation({ kind: "projects", projects: selectedProjects, action }) : void bulkChangeProjects(selectedProjects, action)} onDelete={(project) => { setDeleteTarget(project); setDeleteConfirmation(""); }} />}
            {activeNav === "licenses" && <LicensesView rows={filteredLicenses} filter={licenseFilter} setFilter={setLicenseFilter} onGenerate={() => void openBatchModal()} onCopy={(row) => void copyLicenseCode(row)} onEditPlan={(row) => void openLicensePlanEditor(row)} onEditExpiry={openExpiryEditor} onBulkAction={(rows, action) => action === "revoke" ? setPendingConfirmation({ kind: "licenses", rows, action }) : void bulkChangeLicenses(rows, action)} onAction={(row, action) => action === "revoke" ? setPendingConfirmation({ kind: "license", row, action }) : void changeLicense(row, action)} />}
            {activeNav === "devices" && <DevicesView projectId={currentProject.id} rows={currentDevices} onAdjust={() => switchNav("settings")} onAction={(row, action) => action === "unbind" ? setPendingConfirmation({ kind: "device", row, action }) : void changeDevice(row, action)} />}
            {activeNav === "openapi" && <OpenApiView project={currentProject} onCopy={(message) => showToast(message)}/>}
            {activeNav === "logs" && <AuditLogsView rows={auditRows} loading={auditLoading} error={auditError} onRetry={() => void loadAuditLogs(currentProject.id)} />}
            {activeNav === "security" && <SecurityView rows={currentEvents} onConfigure={() => switchNav("settings")} />}
            {activeNav === "settings" && <SettingsView projectId={currentProject.id} onSaved={(message) => showToast(message)} />}
          </>}
        </div>
      </main>

      {modal && <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && closeMainModal()}>
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <div className="modal-head"><div><span className="eyebrow">{modal === "project" ? "PROJECT" : "LICENSE BATCH"}</span><h2 id="modal-title">{modal === "project" ? "创建新项目" : generatedCodes.length ? "卡密已生成" : "批量生成卡密"}</h2></div><button onClick={closeMainModal} aria-label="关闭">×</button></div>
          {modal === "project" ? <form onSubmit={createProject}>
            <label>项目名称<input name="name" required placeholder="例如：桌面数据助手" autoFocus /></label>
            <label>项目编码<input name="code" required placeholder="DESKTOP-APP" pattern="[A-Za-z0-9-]+" /></label>
            <label>初始环境<CustomSelect name="environment" defaultValue="testing" options={environmentOptions} /></label>
            <p className="form-hint">创建后将自动生成公开 Project ID，项目数据与其他项目完全隔离。</p>
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setModal(null)}>取消</button><button className="button primary">创建项目</button></div>
          </form> : generatedCodes.length ? <section className="generated-result">
            <div className="generated-result-summary"><strong>{generatedCodes.length} 张完整卡密</strong><span>以下内容为明文，可直接选择或一键复制。</span></div>
            <textarea className="generated-code-area" aria-label="已生成的完整卡密" value={generatedCodes.join("\n")} readOnly spellCheck={false} rows={Math.min(12, Math.max(5, generatedCodes.length))} />
            <p className="generated-result-warning">关闭后无法再次查看完整卡密，请先复制并妥善保存。</p>
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => { setActiveNav("licenses"); closeMainModal(); }}>完成</button><button type="button" className="button primary" onClick={() => void copyGeneratedCodes()}>复制全部</button></div>
          </section> : <form onSubmit={generateBatch}>
            <label>所属项目<input value={currentProject.name} readOnly /></label>
            <label>卡类型<CustomSelect name="plan_id" value={batchPlanId} disabled={plansLoading || !plans.length} placeholder={plansLoading ? "正在加载卡类型…" : plans.length ? "请选择天卡、月卡或年卡" : "当前项目暂无可用卡类型"} options={plans.map((plan) => ({ value: plan.id, label: plan.name }))} onChange={(value) => { setBatchPlanId(value); setBatchMaxDevices(plans.find((plan) => plan.id === value)?.max_devices ?? 1); }} /></label>
            <div className="form-grid"><label>生成数量<input name="amount" type="number" defaultValue="100" min="1" max="1000" /></label><label>每张卡设备上限<input name="max_devices" type="number" value={batchMaxDevices} min="1" max="20" onChange={(event) => setBatchMaxDevices(Math.max(1, Math.min(20, Number(event.target.value) || 1)))} /></label></div>
            <label>卡密前缀（选填）<input name="prefix" maxLength={8} placeholder="留空后自动随机生成" autoComplete="off" /></label>
            <p className="form-hint">前缀留空时由服务端随机生成。完整卡密生成后会在页面中明文显示并支持一键复制，不会自动下载。</p>
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setModal(null)}>取消</button><button className="button primary" disabled={plansLoading || !plans.length}>安全生成</button></div>
          </form>}
        </div>
      </div>}
      {editTarget && <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setEditTarget(null)}>
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="edit-project-title">
          <div className="modal-head"><div><span className="eyebrow">PROJECT SETTINGS</span><h2 id="edit-project-title">编辑项目</h2></div><button onClick={() => setEditTarget(null)} aria-label="关闭">×</button></div>
          <form onSubmit={editProject}><label>项目名称<input name="name" defaultValue={editTarget.name} required autoFocus /></label><label>项目编码<input value={editTarget.code} readOnly /></label><label>运行环境<CustomSelect name="environment" defaultValue={editTarget.environment} options={environmentOptions} /></label><p className="form-hint">项目编码和 Project ID 创建后不可修改，避免已经接入的客户端失效。</p><div className="modal-actions"><button type="button" className="button secondary" onClick={() => setEditTarget(null)}>取消</button><button className="button primary">保存修改</button></div></form>
        </div>
      </div>}
      {licensePlanTarget && <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setLicensePlanTarget(null)}>
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="edit-license-plan-title">
          <div className="modal-head"><div><span className="eyebrow">LICENSE PLAN</span><h2 id="edit-license-plan-title">编辑卡密套餐</h2></div><button onClick={() => setLicensePlanTarget(null)} aria-label="关闭">×</button></div>
          <form onSubmit={saveLicensePlan}>
            <label>卡密<input value={licensePlanTarget.code} readOnly /></label>
            <label>授权套餐<CustomSelect name="license_plan_id" value={licensePlanId} disabled={plansLoading || !plans.length} placeholder={plansLoading ? "正在加载套餐…" : plans.length ? "请选择套餐" : "当前项目暂无可用套餐"} options={plans.map((plan) => ({ value: plan.id, label: plan.name }))} onChange={setLicensePlanId} /></label>
            <p className="form-hint">保存后立即使用新套餐规则。已激活卡密会从现在重新计算有效期或次数，现有在线会话将失效并需重新登录。</p>
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setLicensePlanTarget(null)}>取消</button><button className="button primary" disabled={plansLoading || !licensePlanId || licensePlanId === licensePlanTarget.planId}>保存套餐</button></div>
          </form>
        </div>
      </div>}
      {expiryTarget && <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setExpiryTarget(null)}>
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="edit-license-expiry-title">
          <div className="modal-head"><div><span className="eyebrow">LICENSE EXPIRY</span><h2 id="edit-license-expiry-title">编辑到期时间</h2></div><button onClick={() => setExpiryTarget(null)} aria-label="关闭">×</button></div>
          <form onSubmit={saveLicenseExpiry}>
            <label>卡密<input value={expiryTarget.code} readOnly /></label>
            <label>到期日期<input type="date" value={expiryDate} min={formatDateInput(new Date())} disabled={expiryPermanent} required={!expiryPermanent} onChange={(event) => setExpiryDate(event.target.value)} /></label>
            <label className="check-row"><input type="checkbox" checked={expiryPermanent} onChange={(event) => setExpiryPermanent(event.target.checked)} />设为永久有效（清除固定到期时间）</label>
            <p className="form-hint">按北京时间计算，所选日期当天 23:59:59 到期。保存后服务端会按新时间校验，已过期卡密设置未来日期后会恢复可用。</p>
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setExpiryTarget(null)}>取消</button><button className="button primary">保存到期时间</button></div>
          </form>
        </div>
      </div>}
      {deleteTarget && <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setDeleteTarget(null)}>
        <div className="modal-card delete-project-modal" role="dialog" aria-modal="true" aria-labelledby="delete-project-title">
          <div className="modal-head"><div><span className="eyebrow">DANGER ZONE</span><h2 id="delete-project-title">删除项目</h2></div><button onClick={() => setDeleteTarget(null)} aria-label="关闭">×</button></div>
          <div className="delete-warning"><span>!</span><div><strong>此操作无法撤销</strong><p>将永久删除「{deleteTarget.name}」及其客户端、套餐、{deleteTarget.licenses.toLocaleString()} 条授权、设备和会话数据。</p></div></div>
          <form onSubmit={deleteProject}><label>请输入项目编码 <code>{deleteTarget.code}</code> 确认<input value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value.toUpperCase())} autoComplete="off" spellCheck={false} required autoFocus placeholder={deleteTarget.code} /></label><div className="modal-actions"><button type="button" className="button secondary" onClick={() => setDeleteTarget(null)}>取消</button><button className="button danger" disabled={deleteConfirmation !== deleteTarget.code}>永久删除项目</button></div></form>
        </div>
      </div>}
      {pendingConfirmation && <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setPendingConfirmation(null)}>
        <div className="modal-card confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-action-title">
          <div className="modal-head"><div><span className="eyebrow">二次确认</span><h2 id="confirm-action-title">{pendingTitle(pendingConfirmation)}</h2></div><button onClick={() => setPendingConfirmation(null)} aria-label="关闭">×</button></div>
          <div className="delete-warning"><span>!</span><div><strong>{pendingName(pendingConfirmation)}</strong><p>{pendingDescription(pendingConfirmation)}</p></div></div>
          <div className="modal-actions"><button className="button secondary" onClick={() => setPendingConfirmation(null)}>取消</button><button className="button danger" onClick={confirmPendingAction}>确认执行</button></div>
        </div>
      </div>}
      {busyLabel && <div className="busy-overlay" aria-live="assertive"><div><span className="auth-spinner"/><strong>{busyLabel}</strong><small>请稍候，不要重复操作</small></div></div>}
      {toast && <div className="toast"><span>✓</span>{toast}</div>}
    </div>
  );
}

function Overview({ onNavigate, metrics, rows }: { onNavigate: (key: NavKey) => void; metrics: MetricValues; rows: LicenseRow[] }) {
  const metricCards = [
    { label: "有效授权", value: metrics.activeLicenses.toLocaleString(), delta: "实时", note: "数据库统计", icon: "⌁", tone: "blue" },
    { label: "今日激活", value: metrics.todayActivations.toLocaleString(), delta: "今日", note: "成功激活", icon: "↗", tone: "purple" },
    { label: "在线设备", value: metrics.onlineDevices.toLocaleString(), delta: "实时", note: "心跳活跃", icon: "▣", tone: "green" },
    { label: "风险阻断", value: metrics.riskBlocks.toLocaleString(), delta: "近24h", note: "自动处置", icon: "◇", tone: "orange" },
  ];
  const chart = [32, 47, 39, 58, 52, 66, 61, 74, 69, 84, 77, 92, 86, 94];
  return <>
    <section className="metric-grid">
      {metricCards.map((metric) => <article className="metric-card" key={metric.label}><div className={`metric-icon ${metric.tone}`}>{metric.icon}</div><div className="metric-copy"><span>{metric.label}</span><strong>{metric.value}</strong><small><b>{metric.delta}</b> {metric.note}</small></div></article>)}
    </section>
    <section className="dashboard-grid">
      <article className="panel chart-panel">
        <div className="panel-head"><div><h2>激活趋势</h2><p>趋势图为界面示例 · 顶部统计来自数据库</p></div><span className="demo-label">演示数据</span></div>
        <div className="chart-summary"><strong>3,842</strong><span>总激活数</span><em>↑ 14.2%</em></div>
        <div className="bar-chart" aria-label="近14天激活趋势图">{chart.map((height, index) => <div key={index} className="bar-column"><span style={{ height: `${height}%` }} /><i>{index % 2 === 0 ? `${14 + index}日` : ""}</i></div>)}</div>
      </article>
      <article className="panel security-panel">
        <div className="panel-head"><div><h2>安全态势</h2><p>示例评分 · 安全事件列表来自数据库</p></div><button className="link-button" onClick={() => onNavigate("security")}>查看全部</button></div>
        <div className="security-score"><div className="score-orbit"><strong>92</strong><span>安全分</span></div><div><span className="good-dot" />整体状态良好<small>较昨日提升 3 分</small></div></div>
        <div className="risk-row"><span><i className="risk-dot high" />签名异常</span><b>8</b><em>-3</em></div>
        <div className="risk-row"><span><i className="risk-dot medium" />异地登录</span><b>12</b><em>+2</em></div>
        <div className="risk-row"><span><i className="risk-dot low" />版本过旧</span><b>3</b><em>-6</em></div>
      </article>
    </section>
    <section className="panel recent-panel">
      <div className="panel-head"><div><h2>最近激活</h2><p>来自不同项目的最新授权记录</p></div><button className="link-button" onClick={() => onNavigate("licenses")}>管理全部卡密</button></div>
      <div className="table-scroll"><table><thead><tr><th>卡密</th><th>项目 / 套餐</th><th>设备</th><th>激活时间</th><th>状态</th></tr></thead><tbody>
        {rows.slice(0, 4).map((row) => <tr key={row.id ?? row.code}><td><code>{row.code}</code></td><td><strong>{row.project}</strong><small>{row.plan}</small></td><td>{row.device}</td><td>{row.activatedAt ? relativeTime(row.activatedAt) : "尚未激活"}</td><td><StatusBadge status={row.status} /></td></tr>)}
      </tbody></table></div>
    </section>
  </>;
}

function ProjectsView({ projects, onCreate, onSelect, onEdit, onToggle, onBulkAction, onDelete }: { projects: Project[]; onCreate: () => void; onSelect: (id: string) => void; onEdit: (project: Project) => void; onToggle: (project: Project) => void; onBulkAction: (projects: Project[], action: "enable" | "disable") => void; onDelete: (project: Project) => void }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);
  const selectedProjects = projects.filter((project) => selected.has(project.id));
  const allSelected = projects.length > 0 && selectedProjects.length === projects.length;

  useEffect(() => { setSelected(new Set()); }, [projects]);
  useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = selectedProjects.length > 0 && !allSelected; }, [selectedProjects.length, allSelected]);

  function toggleProject(projectId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(projectId)) next.delete(projectId); else next.add(projectId);
      return next;
    });
  }

  function runBulk(action: "enable" | "disable") {
    onBulkAction(selectedProjects, action);
    setSelected(new Set());
  }

  return <section className="panel project-list-panel">
    <div className="project-bulk-toolbar"><span>已选择 {selectedProjects.length} 个项目</span><button disabled={!selectedProjects.length} onClick={() => runBulk("enable")}>批量启用</button><button disabled={!selectedProjects.length} onClick={() => runBulk("disable")}>批量停用</button><button disabled={!selectedProjects.length} onClick={() => setSelected(new Set())}>取消选择</button><small>删除项目仍需逐个输入项目编码确认</small></div>
    <div className="table-scroll">
      <table className="project-table">
        <thead><tr><th><input ref={selectAllRef} type="checkbox" aria-label={allSelected ? "取消全选项目" : "全选项目"} checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(projects.map((project) => project.id)))} /></th><th>项目名称</th><th>项目编码</th><th>Project ID</th><th>客户端</th><th>授权数</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>{projects.map((project) => <tr key={project.id} className={selected.has(project.id) ? "selected-row" : ""}>
          <td><input type="checkbox" aria-label={`选择项目 ${project.name}`} checked={selected.has(project.id)} onChange={() => toggleProject(project.id)} /></td>
          <td><div className="project-name-cell"><span style={{ background: project.color }} /><strong>{project.name}</strong></div></td>
          <td><code>{project.code}</code></td>
          <td><code>{project.id}</code></td>
          <td>{project.apps}</td>
          <td>{project.licenses.toLocaleString()}</td>
          <td><StatusBadge status={project.status} /></td>
          <td><div className="row-actions project-row-actions"><button onClick={() => onSelect(project.id)}>进入</button><button onClick={() => onEdit(project)}>编辑</button><button onClick={() => onToggle(project)}>{project.status === "已停用" ? "启用" : "停用"}</button><button className="danger-link" onClick={() => onDelete(project)}>删除</button></div></td>
        </tr>)}</tbody>
      </table>
    </div>
    {projects.length === 0 && <div className="empty-state"><strong>还没有项目</strong><small>点击右上角“创建项目”开始使用</small><button className="button primary compact" onClick={onCreate}>创建项目</button></div>}
    <div className="pagination"><span>共 {projects.length} 个项目</span></div>
  </section>;
}

function LicensesView({ rows, filter, setFilter, onGenerate, onCopy, onEditPlan, onEditExpiry, onBulkAction, onAction }: { rows: LicenseRow[]; filter: string; setFilter: (value: string) => void; onGenerate: () => void; onCopy: (row: LicenseRow) => void; onEditPlan: (row: LicenseRow) => void; onEditExpiry: (row: LicenseRow) => void; onBulkAction: (rows: LicenseRow[], action: "freeze" | "unfreeze" | "revoke") => void; onAction: (row: LicenseRow, action: "freeze" | "unfreeze" | "revoke") => void }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);
  const rowKeys = rows.map((row) => row.id ?? row.code);
  const selectedCount = rowKeys.filter((key) => selected.has(key)).length;
  const allSelected = rows.length > 0 && selectedCount === rows.length;

  useEffect(() => { setSelected(new Set()); }, [rows]);
  useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = selectedCount > 0 && !allSelected; }, [selectedCount, allSelected]);

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(rowKeys));
  }

  function toggleRow(key: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  const selectedRows = rows.filter((row) => selected.has(row.id ?? row.code));

  return <section className="panel license-panel">
    <div className="license-toolbar"><div><div className="filter-tabs">{["全部", "已激活", "未激活", "即将到期", "已冻结"].map((item) => <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item}</button>)}</div><div className="selection-summary"><span>已选择 {selectedCount} 条</span><button disabled={!selectedCount} onClick={() => { onBulkAction(selectedRows, "freeze"); setSelected(new Set()); }}>批量冻结</button><button disabled={!selectedCount} onClick={() => { onBulkAction(selectedRows, "unfreeze"); setSelected(new Set()); }}>批量解冻</button><button className="danger-link" disabled={!selectedCount} onClick={() => { onBulkAction(selectedRows, "revoke"); setSelected(new Set()); }}>批量作废</button><button disabled={!selectedCount} onClick={() => setSelected(new Set())}>取消选择</button></div></div><button className="button primary compact" onClick={onGenerate}>+ 生成批次</button></div>
    <div className="table-scroll"><table className="license-table"><thead><tr><th><input ref={selectAllRef} type="checkbox" aria-label={allSelected ? "取消全选" : "全选当前列表"} checked={allSelected} onChange={toggleAll} /></th><th>卡密</th><th>所属项目</th><th>套餐</th><th>绑定设备</th><th>有效期</th><th>状态</th><th /></tr></thead><tbody>
      {rows.map((row) => { const key = row.id ?? row.code; return <tr key={key} className={selected.has(key) ? "selected-row" : ""}><td><input type="checkbox" aria-label={`选择 ${row.code}`} checked={selected.has(key)} onChange={() => toggleRow(key)} /></td><td><div className="license-code-cell"><code>{row.code}</code>{row.codeRecoverable ? <button onClick={() => onCopy(row)}>复制</button> : <span title="历史卡密只保存了不可逆哈希，无法恢复完整内容">历史暗文</span>}</div></td><td>{row.project}</td><td>{row.plan}</td><td>{row.device}</td><td>{row.expires}</td><td><StatusBadge status={row.status} /></td><td><div className="row-actions"><button onClick={() => onEditPlan(row)}>编辑套餐</button><button onClick={() => onEditExpiry(row)}>编辑到期</button><button onClick={() => onAction(row, row.status === "已冻结" ? "unfreeze" : "freeze")}>{row.status === "已冻结" ? "解冻" : "冻结"}</button><button className="danger-link" onClick={() => onAction(row, "revoke")}>作废</button></div></td></tr>; })}
    </tbody></table></div>
    {!rows.length && <div className="empty-state"><span>⌕</span><strong>没有匹配的卡密</strong><small>换一个关键词或状态试试</small></div>}
    <div className="pagination"><span>接口返回 {rows.length} 条记录</span></div>
  </section>;
}

function DevicesView({ projectId, rows, onAdjust, onAction }: { projectId: string; rows: DeviceRow[]; onAdjust: () => void; onAction: (row: DeviceRow, action: "block" | "unblock" | "unbind" | "logout") => void }) {
  const [policy, setPolicy] = useState<ProjectSettings | null>(null);
  const [policyLoading, setPolicyLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setPolicyLoading(true);
    fetch(`/api/admin/settings?project_id=${encodeURIComponent(projectId)}`, { cache: "no-store" })
      .then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.message || "策略加载失败"); return body.settings as ProjectSettings; })
      .then((settings) => { if (alive) setPolicy(settings); })
      .catch(() => { if (alive) setPolicy(null); })
      .finally(() => { if (alive) setPolicyLoading(false); });
    return () => { alive = false; };
  }, [projectId]);

  return <div className="split-layout"><section className="panel device-panel"><div className="panel-head"><div><h2>授权设备</h2><p>当前项目共有 {rows.length} 台已绑定设备；在线需在两次心跳周期内上报</p></div><span className="live-indicator"><i />实时状态</span></div><div className="device-list">{rows.map((device) => <article key={device.id ?? device.name}><div className="device-icon">▣</div><div className="device-main"><strong>{device.name}</strong><span>{device.owner} · {device.project}</span></div><div className="device-os"><strong>{device.os}</strong><span>{device.seen}</span></div><div className="device-statuses"><StatusBadge status={device.online ? "在线" : "离线"} /><StatusBadge status={device.risk} /></div><div className="row-actions"><button onClick={() => onAction(device, device.risk === "已封禁" ? "unblock" : "block")}>{device.risk === "已封禁" ? "解封" : "封禁"}</button><button onClick={() => onAction(device, "logout")}>下线</button><button className="danger-link" onClick={() => onAction(device, "unbind")}>解绑</button></div></article>)}</div>{!rows.length && <div className="empty-state"><span>▣</span><strong>暂无绑定设备</strong><small>客户端首次激活后会出现在这里</small></div>}</section><aside className="panel lease-card"><span className="eyebrow">LEASE POLICY</span><h2>授权租约策略</h2><p>{policyLoading ? "正在读取项目策略…" : policy ? "当前策略来自服务器配置。" : "策略读取失败，请稍后重试。"}</p><div className="lease-value"><strong>{policy?.lease_hours ?? "—"}</strong><span>小时<br/>授权租约</span></div><dl><div><dt>心跳间隔</dt><dd>{policy ? `${Math.round(policy.heartbeat_seconds / 60)} 分钟` : "—"}</dd></div><div><dt>最大离线</dt><dd>{policy ? `${policy.offline_grace_hours} 小时` : "—"}</dd></div><div><dt>设备上限</dt><dd>按卡密设置</dd></div></dl><button className="button secondary full" onClick={onAdjust}>调整项目策略</button></aside></div>;
}

function OpenApiView({ project, onCopy }: { project: Project; onCopy: (message: string) => void }) {
  const [selectedPath, setSelectedPath] = useState(endpoints[0].path);
  const [sampleTab, setSampleTab] = useState<"request" | "success" | "error">("request");
  const [language, setLanguage] = useState<"C#" | "cURL" | "JavaScript" | "Lua">("C#");
  const [guideOpen, setGuideOpen] = useState(false);
  const selected = endpoints.find((item) => item.path === selectedPath) ?? endpoints[0];
  const baseUrl = typeof window === "undefined" ? "https://keypilot.darrichan.top/api/v1" : `${window.location.origin}/api/v1`;
  const request = apiRequestExample(selected.path, project);
  const success = apiSuccessExample(selected.path);
  const error = apiErrorExample(selected);
  const sample = sampleTab === "request" ? languageSample(language, selected, baseUrl, request) : JSON.stringify(sampleTab === "success" ? success : error, null, 2);

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      onCopy("内容已复制");
    } catch { onCopy("复制失败，请手动选择内容"); }
  }

  return <div className="api-layout">
    <section className="panel api-intro"><div className="api-tag">API v1 · 稳定</div><h2>用同一种协议，接入任何语言</h2><p>客户端只需请求 HTTPS + JSON 接口。Project ID 隔离业务，App ID 区分 Windows、Lua 等客户端。</p><div className="api-base"><span>生产 Base URL</span><code>{baseUrl}</code><button onClick={() => copy(baseUrl)}>复制地址</button></div><div className="api-project"><span>当前 Project ID</span><code>{project.id}</code><button onClick={() => copy(project.id)}>复制</button><span>默认 App ID</span><code>{project.appId || "创建客户端后生成"}</code><button onClick={() => copy(project.appId || "")} disabled={!project.appId}>复制</button></div><div className="language-list"><span>C# / WPF</span><span>Lua</span><span>C++</span><span>Go</span><span>Java</span><span>Rust</span></div></section>
    <section className="panel endpoint-panel"><div className="panel-head"><div><h2>客户端授权接口</h2><p>{endpoints.length} 个稳定端点 · 点击查看请求与返回</p></div><button className="button secondary compact" onClick={() => setGuideOpen(true)}>查看接入文档</button></div><div className="endpoint-list">{endpoints.map((endpoint) => <button className={`endpoint ${selected.path === endpoint.path ? "active" : ""}`} key={endpoint.path} onClick={() => { setSelectedPath(endpoint.path); setSampleTab("request"); }}><b className={endpoint.method === "GET" ? "get" : "post"}>{endpoint.method}</b><code>{endpoint.path}</code><span><strong>{endpoint.title}</strong><small>{endpoint.desc}</small></span><i>›</i></button>)}</div></section>
    <section className="panel api-example-panel"><div className="api-detail-head"><div><span className="eyebrow">{selected.method} · API REFERENCE</span><h2>{selected.title}</h2><p>{selected.desc}</p></div>{sampleTab === "request" && <CustomSelect compact ariaLabel="示例语言" value={language} options={["C#", "cURL", "JavaScript", "Lua"].map((item) => ({ value: item, label: item }))} onChange={(value) => setLanguage(value as typeof language)} />}</div><div className="api-meta"><span><b>身份校验</b>{selected.auth}</span><span><b>签名原文</b><code>{selected.signature}</code></span></div><div className="code-tabs" role="tablist" aria-label="接口示例"><button className={sampleTab === "request" ? "active" : ""} onClick={() => setSampleTab("request")}>请求示例</button><button className={sampleTab === "success" ? "active" : ""} onClick={() => setSampleTab("success")}>成功返回</button><button className={sampleTab === "error" ? "active" : ""} onClick={() => setSampleTab("error")}>失败返回</button><button className="copy-code" onClick={() => copy(sample)}>复制代码</button></div><pre><code>{sample}</code></pre><div className="api-error-codes"><strong>可能错误码</strong>{selected.errors.map((code) => <code key={code}>{code}</code>)}</div></section>
    {guideOpen && <div className="modal-layer api-guide-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setGuideOpen(false)}><article className="modal-card api-guide" role="dialog" aria-modal="true" aria-labelledby="api-guide-title"><div className="modal-head"><div><span className="eyebrow">KEYPILOT API V1</span><h2 id="api-guide-title">客户端接入文档</h2></div><button onClick={() => setGuideOpen(false)} aria-label="关闭文档">×</button></div><p className="guide-lead">任何语言只要能发送 HTTPS、处理 JSON 并使用 P-256 ECDSA 签名，就能接入 KeyPilot。</p><div className="guide-steps"><article><b>01</b><div><strong>准备项目上下文</strong><p>从后台取得 Project ID 和 App ID，两个 ID 必须成对使用。</p></div></article><article><b>02</b><div><strong>生成设备密钥</strong><p>首次启动生成 P-256 密钥对，私钥留在 Windows DPAPI/TPM 或移动端 KeyStore。</p></div></article><article><b>03</b><div><strong>挑战、签名与激活</strong><p>获取一次性 nonce，按文档顺序拼接原文，签名后调用激活或打开会话。</p></div></article><article><b>04</b><div><strong>校验租约并保持心跳</strong><p>用 /keys/current 公钥验证 ES256 租约，按 heartbeat_seconds 续签并实时接收冻结状态。</p></div></article></div><section className="canonical-guide"><h3>签名必读</h3><ul><li>timestamp 使用 Unix 秒，客户端时钟与服务器偏差不得超过 5 分钟。</li><li>request_nonce 每次请求重新随机生成，禁止重复使用。</li><li>签名使用 ECDSA P-256 + SHA-256，结果使用 Base64URL 编码。</li><li>不要在客户端写入管理员密码、服务端私钥或数据库密钥。</li></ul></section><div className="guide-actions"><button className="button secondary" onClick={() => copy(baseUrl)}>复制 Base URL</button><button className="button primary" onClick={() => { setGuideOpen(false); setSelectedPath("/session/challenge"); setSampleTab("request"); }}>从获取挑战开始</button></div></article></div>}
  </div>;
}

function apiRequestExample(path: string, project: Project): Record<string, unknown> | null {
  const common = { project_id: project.id, app_id: project.appId || "app_windows_wpf", installation_id: "win-9f2a7c18" };
  if (path === "/session/challenge") return common;
  if (path === "/licenses/activate") return { ...common, card_code: "STAR-8K7M-4N2P-Q2LX", device_name: "DESKTOP-7F2A", fingerprint_hash: "sha256:8e2d...91af", device_public_key: { kty: "EC", crv: "P-256", x: "...", y: "..." }, platform: "windows-wpf", os_version: "Windows 11", client_version: "2.4.0", timestamp: 1787800000, nonce: "challenge_nonce", signature: "base64url_signature" };
  if (path === "/session/open") return { ...common, client_version: "2.4.0", timestamp: 1787800000, nonce: "challenge_nonce", signature: "base64url_signature" };
  if (["/session/heartbeat", "/entitlements", "/session/close", "/usage/consume"].includes(path)) return { project_id: project.id, session_id: "sess_01J...", timestamp: 1787800000, nonce: "request_nonce", signature: "base64url_signature", ...(path === "/usage/consume" ? { amount: 1 } : {}) };
  if (path === "/releases/latest") return { project_id: project.id, app_id: project.appId || "app_windows_wpf" };
  return null;
}

function apiSuccessExample(path: string): Record<string, unknown> {
  if (path === "/session/challenge") return { code: "CHALLENGE_CREATED", data: { nonce: "Wf0d...V8q", expires_at: "2026-09-06T12:01:30.000Z", server_time: 1788696000 } };
  if (path === "/licenses/activate") return { code: "LICENSE_ACTIVE", message: "激活成功", server_time: 1788696000, data: { session_id: "sess_01J...", device_id: "dev_01J...", license_id: "lic_01J...", lease: "eyJhbGciOiJFUzI1NiIs...", lease_expires_at: "2026-09-07T00:00:00.000Z", heartbeat_seconds: 180, server_key_id: "key_01J..." } };
  if (path === "/session/open") return { code: "SESSION_OPEN", message: "登录成功", server_time: 1788696000, data: { session_id: "sess_01J...", device_id: "dev_01J...", lease: "eyJhbGciOiJFUzI1NiIs...", lease_expires_at: "2026-09-07T00:00:00.000Z", heartbeat_seconds: 180 } };
  if (path === "/session/heartbeat") return { code: "HEARTBEAT_OK", message: "授权有效", server_time: 1788696180, data: { lease: "eyJhbGciOiJFUzI1NiIs...", lease_expires_at: "2026-09-07T00:03:00.000Z", heartbeat_seconds: 180 } };
  if (path === "/entitlements") return { code: "ENTITLEMENTS_OK", data: { plan: "专业版 · 年卡", entitlements: ["export", "automation", "cloud_sync"] } };
  if (path === "/usage/consume") return { code: "USAGE_CONSUMED", data: { consumed: 1, remaining_uses: 367 } };
  if (path === "/session/close") return { code: "SESSION_CLOSED", message: "会话已安全退出" };
  if (path === "/releases/latest") return { code: "RELEASE_OK", data: { app_id: "app_windows_wpf", name: "Windows 桌面端", platform: "windows-wpf", min_version: "2.3.0", latest_version: "2.4.0", download_url: "https://download.example/app.exe", announcement: "修复稳定性问题" } };
  return { code: "KEY_OK", data: { key_id: "key_01J...", algorithm: "ES256", public_key: { kty: "EC", crv: "P-256", x: "...", y: "..." } } };
}

function apiErrorExample(endpoint: ApiEndpointDoc) {
  return { code: endpoint.errors[0], message: endpoint.errors[0] === "RATE_LIMITED" ? "请求过于频繁，请稍后重试" : "请求未通过授权校验" };
}

function languageSample(language: "C#" | "cURL" | "JavaScript" | "Lua", endpoint: ApiEndpointDoc, baseUrl: string, body: Record<string, unknown> | null) {
  const query = endpoint.method === "GET" && body ? `?${new URLSearchParams(Object.entries(body).map(([key, value]) => [key, String(value)])).toString()}` : "";
  const url = `${baseUrl}${endpoint.path}${query}`;
  const json = body && endpoint.method === "POST" ? JSON.stringify(body, null, 2) : "";
  if (language === "cURL") return endpoint.method === "GET" ? `curl --request GET '${url}'\n` : `curl --request POST '${url}' \\\n  --header 'Content-Type: application/json' \\\n  --data '${json}'`;
  if (language === "JavaScript") return `const response = await fetch("${url}", {\n  method: "${endpoint.method}",${endpoint.method === "POST" ? `\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify(${json}),` : ""}\n});\n\nconst result = await response.json();\nif (!response.ok) throw new Error(result.message);`;
  if (language === "Lua") return `local json = require("cjson")\nlocal http = require("your_https_client")\n${endpoint.method === "POST" ? `local payload = json.decode([[${json}]])\n` : ""}\nlocal response = http.request({\n  method = "${endpoint.method}",\n  url = "${url}",${endpoint.method === "POST" ? `\n  headers = { ["Content-Type"] = "application/json" },\n  body = json.encode(payload)` : ""}\n})\n\nlocal result = json.decode(response.body)`;
  return `using System.Text;\nusing System.Net.Http;\n\nusing var http = new HttpClient();\n${endpoint.method === "POST" ? `using var content = new StringContent(\n    """${json}""", Encoding.UTF8, "application/json");\nvar response = await http.PostAsync("${url}", content);` : `var response = await http.GetAsync("${url}");`}\nvar json = await response.Content.ReadAsStringAsync();\nresponse.EnsureSuccessStatusCode();`;
}

function SecurityView({ rows, onConfigure }: { rows: SecurityRow[]; onConfigure: () => void }) {
  return <div className="security-view"><section className="security-hero"><div><span className="eyebrow">SECURITY CENTER</span><h2>风险可见，授权可控</h2><p>设备签名、随机数防重放和授权状态在每次请求中交叉验证。</p></div><div className="shield-visual"><span>92</span><small>演示评分</small></div></section><section className="panel"><div className="panel-head"><div><h2>最近安全事件</h2><p>当前项目共 {rows.length} 条事件，数字来自安全事件接口</p></div><button className="button secondary compact" onClick={onConfigure}>配置规则</button></div><div className="event-list">{rows.map((event) => <article key={event.id ?? event.title}><StatusBadge status={event.level} /><div><strong>{event.title}</strong><span>{event.meta}</span></div><time>{event.time}</time><b>{event.action}</b></article>)}</div>{!rows.length && <div className="empty-state"><span>◇</span><strong>暂无安全事件</strong><small>当前项目运行平稳</small></div>}</section></div>;
}

function AuditLogsView({ rows, loading, error, onRetry }: { rows: AuditLogRow[]; loading: boolean; error: string; onRetry: () => void }) {
  const [filter, setFilter] = useState<"all" | "project" | "license">("all");
  const visibleRows = rows.filter((row) => filter === "all" || (filter === "project" ? row.resourceType === "project" : row.resourceType === "license" || row.resourceType === "license_batch"));
  if (loading) return <section className="panel content-loading" aria-live="polite"><span className="auth-spinner"/><strong>正在读取操作日志</strong><small>从服务器审计数据库加载真实记录…</small></section>;
  if (error) return <section className="panel content-loading"><strong>操作日志加载失败</strong><small>{error}</small><button className="button primary compact" onClick={onRetry}>重新加载</button></section>;
  return <section className="panel audit-panel">
    <div className="audit-toolbar"><div className="filter-tabs">{[{ value: "all", label: "全部" }, { value: "project", label: "项目日志" }, { value: "license", label: "卡密日志" }].map((item) => <button key={item.value} className={filter === item.value ? "active" : ""} onClick={() => setFilter(item.value as typeof filter)}>{item.label}</button>)}</div><span>最近 {visibleRows.length} 条</span></div>
    <div className="table-scroll"><table className="audit-table"><thead><tr><th>类型</th><th>操作</th><th>对象</th><th>详情</th><th>操作人</th><th>时间</th></tr></thead><tbody>{visibleRows.map((row) => <tr key={row.id}><td><span className={`audit-kind ${row.resourceType === "project" ? "project" : "license"}`}>{row.resourceType === "project" ? "项目" : "卡密"}</span></td><td><strong>{auditActionText(row.action)}</strong></td><td><code>{row.resourceLabel}</code></td><td>{auditDetailText(row)}</td><td>{row.operator}</td><td><time title={new Date(row.createdAt).toLocaleString("zh-CN")}>{relativeTime(row.createdAt)}</time></td></tr>)}</tbody></table></div>
    {!visibleRows.length && <div className="empty-state"><span>≡</span><strong>暂无操作日志</strong><small>后续项目和卡密操作会自动记录在这里</small></div>}
    <div className="pagination"><span>日志由服务器审计数据库提供，最多显示最近 200 条</span></div>
  </section>;
}

function licenseStatus(value: string): LicenseRow["status"] { return value === "active" ? "已激活" : value === "frozen" || value === "revoked" ? "已冻结" : value === "expired" ? "即将到期" : "未激活"; }
function actionText(value: string) { return value === "blocked" ? "已阻断" : value === "frozen" ? "已冻结" : value === "review" ? "待确认" : "观察中"; }
function formatExpiry(expires: unknown, uses: unknown, activatedAt?: unknown) { const date = expires ? new Date(String(expires)).toLocaleDateString("zh-CN") : ""; if (uses !== null && uses !== undefined) return `${date ? `${date} · ` : ""}剩余 ${Number(uses).toLocaleString()} 次`; if (date) return date; return activatedAt ? "永久有效" : "激活后开始计时"; }
function formatDateInput(value: Date) { const offset = value.getTimezoneOffset() * 60000; return new Date(value.getTime() - offset).toISOString().slice(0, 10); }
function parseAuditDetail(value: unknown): Record<string, unknown> { if (value && typeof value === "object") return value as Record<string, unknown>; try { const parsed = JSON.parse(String(value || "{}")); return parsed && typeof parsed === "object" ? parsed : {}; } catch { return {}; } }
function auditActionText(action: string) { return ({ "project.create": "创建项目", "project.update": "编辑项目", "project.enable": "启用项目", "project.disable": "停用项目", "project.delete": "删除项目", "license.generate": "生成卡密", "license.freeze": "冻结卡密", "license.unfreeze": "解冻卡密", "license.revoke": "作废卡密", "license.change_plan": "修改套餐", "license.set_expiry": "修改到期时间" } as Record<string, string>)[action] ?? action; }
function auditDetailText(row: AuditLogRow) {
  const detail = row.detail;
  if (row.action === "license.generate") return `生成 ${Number(detail.quantity ?? 0).toLocaleString()} 张，前缀 ${String(detail.prefix || "随机")}，设备上限 ${String(detail.max_devices ?? 1)}`;
  if (row.action === "license.set_expiry") return detail.expires_at ? `到期时间改为 ${new Date(String(detail.expires_at)).toLocaleString("zh-CN")}` : "已设为永久有效";
  if (row.action === "license.change_plan") return detail.plan_name ? `套餐改为 ${String(detail.plan_name)}` : "已切换授权套餐";
  if (row.action === "project.create") return `创建项目 ${String(detail.name || row.resourceLabel)}${detail.code ? `（${String(detail.code)}）` : ""}`;
  if (row.action === "project.update") { const parts = [detail.name ? `名称：${String(detail.name)}` : "", detail.environment ? `环境：${detail.environment === "production" ? "正式" : "测试"}` : "", detail.status ? `状态：${detail.status === "active" ? "启用" : "停用"}` : ""].filter(Boolean); return parts.join("，") || "项目设置已修改"; }
  if (row.action === "project.enable" || row.action === "project.disable") return detail.bulk ? "通过批量操作执行" : "项目状态已更新";
  return "操作已执行并写入审计记录";
}
function relativeTime(value: string) { const diff = Math.max(0, Date.now() - new Date(value).getTime()); if (diff < 60000) return "刚刚"; if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`; if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`; return `${Math.floor(diff / 86400000)} 天前`; }
function downloadLicenseReport(rows: LicenseRow[], filename: string) { const escape = (value: string) => `"${value.replaceAll('"', '""')}"`; const csv = `\ufeff${["卡密", "项目", "套餐", "设备", "有效期", "状态"].map(escape).join(",")}\n${rows.map((row) => [row.code, row.project, row.plan, row.device, row.expires, row.status].map(escape).join(",")).join("\n")}`; const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url); }

function SettingsView({ projectId, onSaved }: { projectId: string; onSaved: (message: string) => void }) {
  const [saving, setSaving] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [settings, setSettings] = useState<ProjectSettings | null>(null);
  const [settingsError, setSettingsError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoadingSettings(true); setSettingsError("");
    fetch(`/api/admin/settings?project_id=${encodeURIComponent(projectId)}`, { cache: "no-store" })
      .then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.message || "设置加载失败"); return body.settings as ProjectSettings; })
      .then((value) => { if (alive) setSettings(value); })
      .catch((error) => { if (alive) setSettingsError(error instanceof Error ? error.message : "设置加载失败"); })
      .finally(() => { if (alive) setLoadingSettings(false); });
    return () => { alive = false; };
  }, [projectId, reloadKey]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) { onSaved("设置尚未加载完成，请稍后重试"); return; }
    const form = new FormData(event.currentTarget);
    const nextSettings: ProjectSettings = {
      heartbeat_seconds: Number(form.get("heartbeat")), lease_hours: Number(form.get("lease")), offline_grace_hours: Number(form.get("offline")), max_devices: settings.max_devices, replay_protection: form.get("replay") === "on" ? 1 : 0, auto_freeze_risk: form.get("freeze") === "on" ? 1 : 0,
    };
    setSaving(true);
    try {
      const response = await fetch("/api/admin/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({
        project_id: projectId, ...nextSettings, replay_protection: Boolean(nextSettings.replay_protection), auto_freeze_risk: Boolean(nextSettings.auto_freeze_risk),
      }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "设置保存失败");
      setSettings(nextSettings);
      onSaved("项目授权策略已保存并立即生效");
    } catch (error) { onSaved(error instanceof Error ? error.message : "设置保存失败"); }
    finally { setSaving(false); }
  }
  if (loadingSettings) return <section className="panel content-loading"><span className="auth-spinner"/><strong>正在读取项目设置</strong><small>请稍候…</small></section>;
  if (settingsError || !settings) return <section className="panel content-loading"><strong>设置加载失败</strong><small>{settingsError || "服务器没有返回设置"}</small><button className="button primary compact" onClick={() => setReloadKey((value) => value + 1)}>重新加载</button></section>;
  return <div className="settings-layout single"><form className="panel settings-form" key={`${projectId}-${reloadKey}`} onSubmit={save}><h2>项目授权策略</h2><p>客户端按服务端返回的间隔发送心跳；设备连续两个心跳周期未上报时，后台显示离线。</p><div className="form-grid"><label>心跳间隔<CustomSelect name="heartbeat" defaultValue={String(settings.heartbeat_seconds)} options={[{ value: "60", label: "1 分钟" }, { value: "180", label: "3 分钟" }, { value: "300", label: "5 分钟" }]} /></label><label>授权租约<CustomSelect name="lease" defaultValue={String(settings.lease_hours)} options={[{ value: "6", label: "6 小时" }, { value: "12", label: "12 小时" }, { value: "24", label: "24 小时" }]} /></label></div><div className="form-grid"><label>最大离线时间<CustomSelect name="offline" defaultValue={String(settings.offline_grace_hours)} options={[{ value: "0", label: "必须在线" }, { value: "12", label: "12 小时" }, { value: "24", label: "24 小时" }, { value: "72", label: "72 小时" }]} /></label></div><p className="form-hint">设备上限已移到“生成卡密”，可为每批卡密分别设置，已有卡密不会被这里的策略覆盖。</p><label className="toggle-row"><span><strong>启用防重放</strong><small>校验时间戳、随机数与一次性挑战</small></span><input name="replay" type="checkbox" defaultChecked={Boolean(settings.replay_protection)} /></label><label className="toggle-row"><span><strong>高风险行为自动冻结</strong><small>达到风险阈值后停止签发新租约</small></span><input name="freeze" type="checkbox" defaultChecked={Boolean(settings.auto_freeze_risk)} /></label><div className="settings-actions"><button type="button" className="button secondary" onClick={() => setReloadKey((value) => value + 1)} disabled={saving}>放弃修改</button><button className="button primary" disabled={saving}>{saving ? "正在保存…" : "保存设置"}</button></div></form></div>;
}
