"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

type NavKey = "overview" | "projects" | "licenses" | "devices" | "openapi" | "security" | "settings";

type Project = {
  id: string;
  name: string;
  code: string;
  apps: number;
  licenses: number;
  status: "运行中" | "测试中";
  color: string;
  appId?: string;
};

type LicenseRow = {
  id?: string;
  code: string;
  project: string;
  plan: string;
  device: string;
  expires: string;
  status: "已激活" | "未激活" | "即将到期" | "已冻结";
};

type DeviceRow = { id?: string; name: string; owner?: string; project: string; os: string; seen: string; risk: string };
type SecurityRow = { id?: string; level: string; title: string; meta: string; time: string; action: string };
type MetricValues = { activeLicenses: number; todayActivations: number; onlineDevices: number; riskBlocks: number };

const navItems: { key: NavKey; label: string; icon: string }[] = [
  { key: "overview", label: "概览", icon: "⌂" },
  { key: "projects", label: "项目中心", icon: "◫" },
  { key: "licenses", label: "卡密管理", icon: "⌁" },
  { key: "devices", label: "设备与会话", icon: "▣" },
  { key: "openapi", label: "OpenAPI", icon: "〈〉" },
  { key: "security", label: "安全中心", icon: "◇" },
  { key: "settings", label: "系统设置", icon: "⚙" },
];

const initialProjects: Project[] = [
  { id: "prj_01HQ8M2K9F", name: "星图数据助手", code: "STAR-DESK", apps: 3, licenses: 12840, status: "运行中", color: "#2764ff", appId: "app_windows_wpf" },
  { id: "prj_01HQ9A7P3D", name: "灵犀自动化", code: "LINGXI-AUTO", apps: 2, licenses: 6318, status: "运行中", color: "#7c4dff", appId: "app_windows_wpf" },
  { id: "prj_01HR1B4C8Q", name: "Lua 工具箱", code: "LUA-TOOLS", apps: 1, licenses: 860, status: "测试中", color: "#0ca678", appId: "app_lua" },
];

const initialLicenses: LicenseRow[] = [
  { code: "STAR-8K7M-••••-Q2LX", project: "星图数据助手", plan: "专业版 · 年卡", device: "DESKTOP-7F2A", expires: "2027-08-24", status: "已激活" },
  { code: "STAR-3P9D-••••-M6WR", project: "星图数据助手", plan: "标准版 · 月卡", device: "未绑定", expires: "激活后 30 天", status: "未激活" },
  { code: "LXAU-5C2N-••••-R8EV", project: "灵犀自动化", plan: "团队版 · 年卡", device: "WIN-DEV-019", expires: "2026-09-03", status: "即将到期" },
  { code: "LUA-7J4X-••••-P1DK", project: "Lua 工具箱", plan: "开发者 · 次数卡", device: "VM-LAB-03", expires: "剩余 368 次", status: "已激活" },
  { code: "STAR-2B6H-••••-W9TN", project: "星图数据助手", plan: "专业版 · 永久", device: "PC-WORK-12", expires: "永久", status: "已冻结" },
];

const devices = [
  { name: "DESKTOP-7F2A", owner: "用户 10827", project: "星图数据助手", os: "Windows 11", seen: "刚刚", risk: "可信" },
  { name: "WIN-DEV-019", owner: "企业客户 A", project: "灵犀自动化", os: "Windows 10", seen: "3 分钟前", risk: "可信" },
  { name: "VM-LAB-03", owner: "开发者 042", project: "Lua 工具箱", os: "Windows Server", seen: "18 分钟前", risk: "观察" },
  { name: "OFFICE-PC-6", owner: "用户 10243", project: "星图数据助手", os: "Windows 11", seen: "2 小时前", risk: "可信" },
];

const securityEvents = [
  { level: "高", title: "签名校验连续失败", meta: "星图数据助手 · 设备 UNKNOWN-32", time: "2 分钟前", action: "已阻断" },
  { level: "中", title: "同一卡密短时间跨地区登录", meta: "灵犀自动化 · 上海 → 新加坡", time: "26 分钟前", action: "待确认" },
  { level: "中", title: "客户端版本低于安全基线", meta: "星图数据助手 · v2.3.1", time: "1 小时前", action: "已要求升级" },
  { level: "低", title: "设备指纹发生轻微变化", meta: "Lua 工具箱 · VM-LAB-03", time: "3 小时前", action: "观察中" },
];

const endpoints = [
  { method: "POST", path: "/v1/licenses/activate", title: "激活卡密", desc: "绑定项目、客户端与设备公钥" },
  { method: "GET", path: "/v1/session/challenge", title: "获取挑战", desc: "生成一次性随机挑战，防止重放" },
  { method: "POST", path: "/v1/session/open", title: "打开会话", desc: "校验设备签名并签发短期会话" },
  { method: "POST", path: "/v1/session/heartbeat", title: "会话心跳", desc: "续签授权、同步风控与版本策略" },
  { method: "GET", path: "/v1/entitlements", title: "获取权限", desc: "返回当前设备可用的功能代码" },
];

const pageTitles: Record<NavKey, [string, string]> = {
  overview: ["运行概览", "掌握所有项目的授权状态与风险变化"],
  projects: ["项目中心", "隔离管理每个产品的客户端、套餐和授权策略"],
  licenses: ["卡密管理", "生成、查询和控制全项目卡密生命周期"],
  devices: ["设备与会话", "查看在线状态、绑定设备与授权租约"],
  openapi: ["OpenAPI", "使用统一协议接入 C#、Lua 和其他语言"],
  security: ["安全中心", "识别共享、重放、篡改与异常设备"],
  settings: ["系统设置", "配置平台默认策略与后台安全选项"],
};

function StatusBadge({ status }: { status: string }) {
  const tone = status === "已激活" || status === "运行中" || status === "可信" || status === "已阻断"
    ? "success"
    : status === "已冻结" || status === "高"
      ? "danger"
      : status === "未激活"
        ? "neutral"
        : "warning";
  return <span className={`badge badge-${tone}`}>{status}</span>;
}

export default function Home() {
  const [activeNav, setActiveNav] = useState<NavKey>("overview");
  const [projects, setProjects] = useState(initialProjects);
  const [projectId, setProjectId] = useState(initialProjects[0].id);
  const [licenses, setLicenses] = useState(initialLicenses);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [modal, setModal] = useState<"project" | "batch" | null>(null);
  const [toast, setToast] = useState("");
  const [query, setQuery] = useState("");
  const [licenseFilter, setLicenseFilter] = useState("全部");
  const [deviceRows, setDeviceRows] = useState<DeviceRow[]>(devices);
  const [eventRows, setEventRows] = useState<SecurityRow[]>(securityEvents);
  const [metrics, setMetrics] = useState<MetricValues>({ activeLicenses: 0, todayActivations: 0, onlineDevices: 0, riskBlocks: 0 });
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [adminUser, setAdminUser] = useState({ displayName: "超级管理员", email: "admin@keypilot.local" });
  const currentProject = projects.find((project) => project.id === projectId) ?? projects[0];
  const [title, subtitle] = pageTitles[activeNav];

  const filteredLicenses = useMemo(() => licenses.filter((item) => {
    const matchesQuery = `${item.code}${item.project}${item.plan}${item.device}`.toLowerCase().includes(query.toLowerCase());
    return item.project === currentProject.name && matchesQuery && (licenseFilter === "全部" || item.status === licenseFilter);
  }), [licenses, query, licenseFilter, currentProject.name]);

  const currentDevices = useMemo(() => deviceRows.filter((item) => item.project === currentProject.name), [deviceRows, currentProject.name]);
  const currentEvents = useMemo(() => eventRows.filter((item) => item.meta.includes(currentProject.name)), [eventRows, currentProject.name]);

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
        const nextProjects: Project[] = body.projects.map((project: Record<string, unknown>) => ({
          id: String(project.id), name: String(project.name), code: String(project.code), apps: Number(project.apps), licenses: Number(project.licenses),
          status: project.environment === "testing" ? "测试中" : project.status === "active" ? "运行中" : "测试中", color: String(project.color), appId: String(project.default_app_id || ""),
        }));
        const nextLicenses: LicenseRow[] = body.licenses.map((item: Record<string, unknown>) => ({
          id: String(item.id), code: String(item.code), project: String(item.project), plan: String(item.plan), device: String(item.device),
          expires: formatExpiry(item.expires, item.remaining_uses), status: licenseStatus(String(item.status)),
        }));
        const nextDevices: DeviceRow[] = body.devices.map((item: Record<string, unknown>) => ({
          id: String(item.id), name: String(item.name), owner: String(item.installation_id), project: String(item.project),
          os: String(item.os_version || item.platform), seen: relativeTime(String(item.last_seen_at)), risk: item.risk === "trusted" ? "可信" : item.risk === "blocked" ? "已封禁" : "观察",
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
      })
      .catch((error) => setLoadError(error instanceof Error ? error.message : "后台数据加载失败"))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, []);

  function switchNav(key: NavKey) {
    setActiveNav(key);
    setMobileMenu(false);
    setQuery("");
  }

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") || "新项目");
    const code = String(form.get("code") || "NEW-PROJECT").toUpperCase();
    try {
      const response = await fetch("/api/admin/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, code, environment: form.get("environment") === "正式环境" ? "production" : "testing" }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "创建项目失败");
      const project: Project = { ...body.project, status: "测试中", appId: body.app_id };
      setProjects((items) => [...items, project]); setProjectId(project.id); setModal(null); setActiveNav("projects"); showToast(`项目「${name}」已创建`);
    } catch (error) { showToast(error instanceof Error ? error.message : "创建项目失败"); }
  }

  async function generateBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = Number(form.get("amount") || 100);
    const plan = String(form.get("plan") || "专业版 · 年卡");
    try {
      const response = await fetch("/api/admin/licenses/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project_id: currentProject.id, amount, prefix: form.get("prefix") }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "生成卡密失败");
      const generated: LicenseRow[] = body.licenses.map((item: { id: string; code: string; masked: string }) => ({ id: item.id, code: item.masked || maskClientCode(item.code), project: currentProject.name, plan, device: "未绑定", expires: "激活后开始计时", status: "未激活" }));
      setLicenses((items) => [...generated, ...items]);
      downloadCodes(body.codes, `${currentProject.code}-${body.batch_id}.txt`);
      setModal(null); setActiveNav("licenses"); showToast(`已安全生成并下载 ${amount} 张卡密`);
    } catch (error) { showToast(error instanceof Error ? error.message : "生成卡密失败"); }
  }

  async function changeLicense(row: LicenseRow, action: "freeze" | "unfreeze" | "revoke") {
    if (!row.id) return;
    if (action === "revoke" && !window.confirm("作废后现有会话会立即失效，确认继续吗？")) return;
    try {
      const response = await fetch("/api/admin/licenses/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ license_id: row.id, action }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.message || "操作失败");
      setLicenses((items) => items.map((item) => item.id === row.id ? { ...item, status: action === "unfreeze" ? "已激活" : "已冻结" } : item));
      showToast(action === "freeze" ? "卡密已冻结并吊销在线会话" : action === "unfreeze" ? "卡密已恢复" : "卡密已作废");
    } catch (error) { showToast(error instanceof Error ? error.message : "卡密操作失败"); }
  }

  async function changeDevice(row: DeviceRow, action: "block" | "unblock" | "unbind" | "logout") {
    if (!row.id) return;
    if (action === "unbind" && !window.confirm("解绑会撤销设备的所有在线会话，确认继续吗？")) return;
    try {
      const response = await fetch("/api/admin/devices/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ device_id: row.id, action }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.message || "设备操作失败");
      if (action === "unbind") setDeviceRows((items) => items.filter((item) => item.id !== row.id));
      else if (action === "block" || action === "unblock") setDeviceRows((items) => items.map((item) => item.id === row.id ? { ...item, risk: action === "block" ? "已封禁" : "可信" } : item));
      showToast(action === "unbind" ? "设备已解绑" : action === "logout" ? "设备已强制下线" : action === "block" ? "设备已封禁" : "设备已解除封禁");
    } catch (error) { showToast(error instanceof Error ? error.message : "设备操作失败"); }
  }

  async function logout() {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("退出失败");
      window.location.replace("/login");
    } catch (error) { showToast(error instanceof Error ? error.message : "退出失败"); }
  }

  if (!authReady) {
    return <main className="auth-state"><div className="auth-state-card"><div className="brand-mark"><span>K</span></div>{loading ? <><span className="auth-spinner"/><strong>正在验证管理员会话</strong><small>请稍候…</small></> : <><strong>后台暂时无法加载</strong><small>{loadError}</small><button onClick={() => window.location.reload()}>重新尝试</button></>}</div></main>;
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
            {item.key === "security" && <em>3</em>}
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
        <div className="status-ring"><span>72%</span></div>
        <div><strong>系统运行平稳</strong><small>4 核 4G · 负载正常</small></div>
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
            <select id="project-select" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </div>
          <div className="top-actions">
            <div className="global-search"><span>⌕</span><input aria-label="全局搜索" placeholder="搜索卡密、设备..." value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></div>
            <button className="icon-button" aria-label="帮助">?</button>
            <button className="icon-button notification" aria-label="通知">♢<i /></button>
          </div>
        </header>

        <div className="page-wrap">
          <section className="page-heading">
            <div><span className="eyebrow">{currentProject.code} · 正式环境 {loading ? "· 正在同步" : "· 已同步"}</span><h1>{title}</h1><p>{subtitle}</p></div>
            <div className="heading-actions">
              <button className="button secondary" onClick={() => { downloadLicenseReport(filteredLicenses, `${currentProject.code}-licenses.csv`); showToast("当前项目报表已导出"); }}>导出报表</button>
              <button className="button primary" onClick={() => setModal(activeNav === "projects" ? "project" : "batch")}>{activeNav === "projects" ? "+ 创建项目" : "+ 生成卡密"}</button>
            </div>
          </section>

          {activeNav === "overview" && <Overview onNavigate={switchNav} metrics={metrics} rows={filteredLicenses} />}
          {activeNav === "projects" && <ProjectsView projects={projects} onCreate={() => setModal("project")} onSelect={(id) => { setProjectId(id); setActiveNav("overview"); }} />}
          {activeNav === "licenses" && <LicensesView rows={filteredLicenses} filter={licenseFilter} setFilter={setLicenseFilter} onGenerate={() => setModal("batch")} onAction={changeLicense} />}
          {activeNav === "devices" && <DevicesView rows={currentDevices} onAction={changeDevice} />}
          {activeNav === "openapi" && <OpenApiView project={currentProject} onCopy={() => showToast("示例请求已复制")}/>} 
          {activeNav === "security" && <SecurityView rows={currentEvents} />}
          {activeNav === "settings" && <SettingsView projectId={currentProject.id} onSaved={(message) => showToast(message)} />}
        </div>
      </main>

      {modal && <div className="modal-layer" role="presentation" onMouseDown={(event) => event.currentTarget === event.target && setModal(null)}>
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <div className="modal-head"><div><span className="eyebrow">{modal === "project" ? "PROJECT" : "LICENSE BATCH"}</span><h2 id="modal-title">{modal === "project" ? "创建新项目" : "批量生成卡密"}</h2></div><button onClick={() => setModal(null)} aria-label="关闭">×</button></div>
          {modal === "project" ? <form onSubmit={createProject}>
            <label>项目名称<input name="name" required placeholder="例如：桌面数据助手" autoFocus /></label>
            <label>项目编码<input name="code" required placeholder="DESKTOP-APP" pattern="[A-Za-z0-9-]+" /></label>
            <label>初始环境<select name="environment"><option>测试环境</option><option>正式环境</option></select></label>
            <p className="form-hint">创建后将自动生成公开 Project ID，项目数据与其他项目完全隔离。</p>
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setModal(null)}>取消</button><button className="button primary">创建项目</button></div>
          </form> : <form onSubmit={generateBatch}>
            <label>所属项目<input value={currentProject.name} readOnly /></label>
            <label>授权套餐<select name="plan"><option>专业版 · 年卡</option><option>标准版 · 月卡</option><option>开发者 · 次数卡</option><option>永久授权</option></select></label>
            <div className="form-grid"><label>生成数量<input name="amount" type="number" defaultValue="100" min="1" max="10000" /></label><label>卡密前缀<input name="prefix" defaultValue={currentProject.code.slice(0, 4)} /></label></div>
            <label className="check-row"><input type="checkbox" defaultChecked /> 生成完成后仅显示一次完整卡密</label>
            <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setModal(null)}>取消</button><button className="button primary">安全生成</button></div>
          </form>}
        </div>
      </div>}
      {toast && <div className="toast"><span>✓</span>{toast}</div>}
    </div>
  );
}

function Overview({ onNavigate, metrics, rows }: { onNavigate: (key: NavKey) => void; metrics: MetricValues; rows: LicenseRow[] }) {
  const metricCards = [
    { label: "有效授权", value: metrics.activeLicenses.toLocaleString(), delta: "实时", note: "数据库统计", icon: "⌁", tone: "blue" },
    { label: "今日激活", value: metrics.todayActivations.toLocaleString(), delta: "今日", note: "成功激活", icon: "↗", tone: "purple" },
    { label: "在线设备", value: metrics.onlineDevices.toLocaleString(), delta: "实时", note: "会话有效", icon: "▣", tone: "green" },
    { label: "风险阻断", value: metrics.riskBlocks.toLocaleString(), delta: "近24h", note: "自动处置", icon: "◇", tone: "orange" },
  ];
  const chart = [32, 47, 39, 58, 52, 66, 61, 74, 69, 84, 77, 92, 86, 94];
  return <>
    <section className="metric-grid">
      {metricCards.map((metric) => <article className="metric-card" key={metric.label}><div className={`metric-icon ${metric.tone}`}>{metric.icon}</div><div className="metric-copy"><span>{metric.label}</span><strong>{metric.value}</strong><small><b>{metric.delta}</b> {metric.note}</small></div></article>)}
    </section>
    <section className="dashboard-grid">
      <article className="panel chart-panel">
        <div className="panel-head"><div><h2>激活趋势</h2><p>近 14 天所有项目的成功激活量</p></div><select aria-label="趋势时间范围"><option>近 14 天</option><option>近 30 天</option></select></div>
        <div className="chart-summary"><strong>3,842</strong><span>总激活数</span><em>↑ 14.2%</em></div>
        <div className="bar-chart" aria-label="近14天激活趋势图">{chart.map((height, index) => <div key={index} className="bar-column"><span style={{ height: `${height}%` }} /><i>{index % 2 === 0 ? `${14 + index}日` : ""}</i></div>)}</div>
      </article>
      <article className="panel security-panel">
        <div className="panel-head"><div><h2>安全态势</h2><p>实时授权风险评分</p></div><button className="link-button" onClick={() => onNavigate("security")}>查看全部</button></div>
        <div className="security-score"><div className="score-orbit"><strong>92</strong><span>安全分</span></div><div><span className="good-dot" />整体状态良好<small>较昨日提升 3 分</small></div></div>
        <div className="risk-row"><span><i className="risk-dot high" />签名异常</span><b>8</b><em>-3</em></div>
        <div className="risk-row"><span><i className="risk-dot medium" />异地登录</span><b>12</b><em>+2</em></div>
        <div className="risk-row"><span><i className="risk-dot low" />版本过旧</span><b>3</b><em>-6</em></div>
      </article>
    </section>
    <section className="panel recent-panel">
      <div className="panel-head"><div><h2>最近激活</h2><p>来自不同项目的最新授权记录</p></div><button className="link-button" onClick={() => onNavigate("licenses")}>管理全部卡密</button></div>
      <div className="table-scroll"><table><thead><tr><th>卡密</th><th>项目 / 套餐</th><th>设备</th><th>激活时间</th><th>状态</th></tr></thead><tbody>
        {rows.slice(0, 4).map((row, index) => <tr key={row.id ?? row.code}><td><code>{row.code}</code></td><td><strong>{row.project}</strong><small>{row.plan}</small></td><td>{row.device}</td><td>{index === 0 ? "刚刚" : `${index * 7} 分钟前`}</td><td><StatusBadge status={row.status} /></td></tr>)}
      </tbody></table></div>
    </section>
  </>;
}

function ProjectsView({ projects, onCreate, onSelect }: { projects: Project[]; onCreate: () => void; onSelect: (id: string) => void }) {
  return <section className="project-grid">
    {projects.map((project) => <article className="project-card" key={project.id}>
      <div className="project-card-top"><span className="project-monogram" style={{ background: project.color }}>{project.name.slice(0, 1)}</span><StatusBadge status={project.status} /></div>
      <h2>{project.name}</h2><code>{project.id}</code>
      <div className="project-stats"><span><strong>{project.apps}</strong>客户端</span><span><strong>{project.licenses.toLocaleString()}</strong>授权</span></div>
      <div className="project-meta"><span>{project.code}</span><button onClick={() => onSelect(project.id)}>进入项目 →</button></div>
    </article>)}
    <button className="project-card add-project" onClick={onCreate}><span>＋</span><strong>创建新项目</strong><small>建立独立的授权与风控空间</small></button>
  </section>;
}

function LicensesView({ rows, filter, setFilter, onGenerate, onAction }: { rows: LicenseRow[]; filter: string; setFilter: (value: string) => void; onGenerate: () => void; onAction: (row: LicenseRow, action: "freeze" | "unfreeze" | "revoke") => void }) {
  return <section className="panel license-panel">
    <div className="license-toolbar"><div className="filter-tabs">{["全部", "已激活", "未激活", "即将到期", "已冻结"].map((item) => <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item}</button>)}</div><button className="button primary compact" onClick={onGenerate}>+ 生成批次</button></div>
    <div className="table-scroll"><table className="license-table"><thead><tr><th><input type="checkbox" aria-label="全选" /></th><th>卡密</th><th>所属项目</th><th>套餐</th><th>绑定设备</th><th>有效期</th><th>状态</th><th /></tr></thead><tbody>
      {rows.map((row) => <tr key={row.id ?? row.code}><td><input type="checkbox" aria-label={`选择 ${row.code}`} /></td><td><code>{row.code}</code></td><td>{row.project}</td><td>{row.plan}</td><td>{row.device}</td><td>{row.expires}</td><td><StatusBadge status={row.status} /></td><td><div className="row-actions"><button onClick={() => onAction(row, row.status === "已冻结" ? "unfreeze" : "freeze")}>{row.status === "已冻结" ? "解冻" : "冻结"}</button><button className="danger-link" onClick={() => onAction(row, "revoke")}>作废</button></div></td></tr>)}
    </tbody></table></div>
    {!rows.length && <div className="empty-state"><span>⌕</span><strong>没有匹配的卡密</strong><small>换一个关键词或状态试试</small></div>}
    <div className="pagination"><span>共 {rows.length} 条记录</span><div><button disabled>‹</button><button className="active">1</button><button>2</button><button>3</button><button>›</button></div></div>
  </section>;
}

function DevicesView({ rows, onAction }: { rows: DeviceRow[]; onAction: (row: DeviceRow, action: "block" | "unblock" | "unbind" | "logout") => void }) {
  return <div className="split-layout"><section className="panel device-panel"><div className="panel-head"><div><h2>授权设备</h2><p>当前项目共有 {rows.length} 台已绑定设备</p></div><span className="live-indicator"><i />实时数据</span></div><div className="device-list">{rows.map((device) => <article key={device.id ?? device.name}><div className="device-icon">▣</div><div className="device-main"><strong>{device.name}</strong><span>{device.owner} · {device.project}</span></div><div className="device-os"><strong>{device.os}</strong><span>{device.seen}</span></div><StatusBadge status={device.risk} /><div className="row-actions"><button onClick={() => onAction(device, device.risk === "已封禁" ? "unblock" : "block")}>{device.risk === "已封禁" ? "解封" : "封禁"}</button><button className="danger-link" onClick={() => onAction(device, "unbind")}>解绑</button></div></article>)}</div>{!rows.length && <div className="empty-state"><span>▣</span><strong>暂无绑定设备</strong><small>客户端首次激活后会出现在这里</small></div>}</section><aside className="panel lease-card"><span className="eyebrow">LEASE POLICY</span><h2>授权租约策略</h2><p>短期租约让被冻结或被破解的客户端快速失效。</p><div className="lease-value"><strong>12</strong><span>小时<br/>默认租约</span></div><dl><div><dt>心跳间隔</dt><dd>3 分钟</dd></div><div><dt>最大离线</dt><dd>24 小时</dd></div><div><dt>单卡设备</dt><dd>1 台</dd></div></dl><button className="button secondary full">调整项目策略</button></aside></div>;
}

function OpenApiView({ project, onCopy }: { project: Project; onCopy: () => void }) {
  return <div className="api-layout"><section className="panel api-intro"><div className="api-tag">API v1 · 稳定</div><h2>用同一种协议，接入任何语言</h2><p>所有客户端使用 HTTPS + JSON。Project ID、App ID、时间戳、随机数与设备签名共同确定请求身份。</p><div className="api-project"><span>当前 Project ID</span><code>{project.id}</code><button onClick={onCopy}>复制</button><span>默认 App ID</span><code>{project.appId || "创建客户端后生成"}</code><button onClick={onCopy}>复制</button></div><div className="language-list"><span>C#</span><span>Lua</span><span>C++</span><span>Go</span><span>Java</span><span>Rust</span></div></section><section className="panel endpoint-panel"><div className="panel-head"><div><h2>客户端授权接口</h2><p>Base URL · /api/v1</p></div><button className="button secondary compact">查看文档</button></div>{endpoints.map((endpoint) => <article className="endpoint" key={endpoint.path}><b className={endpoint.method === "GET" ? "get" : "post"}>{endpoint.method}</b><code>{endpoint.path}</code><div><strong>{endpoint.title}</strong><span>{endpoint.desc}</span></div><button>›</button></article>)}</section><section className="panel request-panel"><div className="panel-head"><div><h2>统一请求字段</h2><p>任何语言均需携带相同的项目上下文</p></div><button className="link-button" onClick={onCopy}>复制示例</button></div><pre>{`project_id: ${project.id}\napp_id: ${project.appId || "app_id"}\nclient_version: 2.4.0\ntimestamp: 1787800000\nnonce: 8f3c...91ad\nkey_id: device-key-v1\nsignature: MEUCIQ...`}</pre></section></div>;
}

function SecurityView({ rows }: { rows: SecurityRow[] }) {
  return <div className="security-view"><section className="security-hero"><div><span className="eyebrow">SECURITY CENTER</span><h2>风险可见，授权可控</h2><p>设备签名、随机数防重放和授权状态在每次请求中交叉验证。</p></div><div className="shield-visual"><span>92</span><small>安全分</small></div></section><section className="panel"><div className="panel-head"><div><h2>最近安全事件</h2><p>按照风险等级自动执行对应处置策略</p></div><button className="button secondary compact">配置规则</button></div><div className="event-list">{rows.map((event) => <article key={event.id ?? event.title}><StatusBadge status={event.level} /><div><strong>{event.title}</strong><span>{event.meta}</span></div><time>{event.time}</time><b>{event.action}</b><button className="more-button">•••</button></article>)}</div>{!rows.length && <div className="empty-state"><span>◇</span><strong>暂无安全事件</strong><small>当前项目运行平稳</small></div>}</section></div>;
}

function licenseStatus(value: string): LicenseRow["status"] { return value === "active" ? "已激活" : value === "frozen" || value === "revoked" ? "已冻结" : value === "expired" ? "即将到期" : "未激活"; }
function actionText(value: string) { return value === "blocked" ? "已阻断" : value === "frozen" ? "已冻结" : value === "review" ? "待确认" : "观察中"; }
function formatExpiry(expires: unknown, uses: unknown) { if (uses !== null && uses !== undefined) return `剩余 ${Number(uses).toLocaleString()} 次`; if (!expires) return "激活后开始计时"; return new Date(String(expires)).toLocaleDateString("zh-CN"); }
function relativeTime(value: string) { const diff = Math.max(0, Date.now() - new Date(value).getTime()); if (diff < 60000) return "刚刚"; if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`; if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`; return `${Math.floor(diff / 86400000)} 天前`; }
function maskClientCode(code: string) { const parts = code.split("-"); return parts.length >= 4 ? `${parts[0]}-${parts[1]}-••••-${parts.at(-1)}` : code; }
function downloadCodes(codes: string[], filename: string) { const blob = new Blob([codes.join("\n")], { type: "text/plain;charset=utf-8" }); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url); }
function downloadLicenseReport(rows: LicenseRow[], filename: string) { const escape = (value: string) => `"${value.replaceAll('"', '""')}"`; const csv = `\ufeff${["卡密", "项目", "套餐", "设备", "有效期", "状态"].map(escape).join(",")}\n${rows.map((row) => [row.code, row.project, row.plan, row.device, row.expires, row.status].map(escape).join(",")).join("\n")}`; const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url); }

function SettingsView({ projectId, onSaved }: { projectId: string; onSaved: (message: string) => void }) {
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/admin/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({
        project_id: projectId, heartbeat_seconds: Number(form.get("heartbeat")), lease_hours: Number(form.get("lease")), offline_grace_hours: Number(form.get("offline")), max_devices: Number(form.get("devices")), replay_protection: form.get("replay") === "on", auto_freeze_risk: form.get("freeze") === "on",
      }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "设置保存失败");
      onSaved("项目授权策略已保存并立即生效");
    } catch (error) { onSaved(error instanceof Error ? error.message : "设置保存失败"); }
  }
  return <div className="settings-layout"><aside className="settings-nav"><button className="active">授权策略</button><button>管理员安全</button><button>通知与 Webhook</button><button>数据与备份</button></aside><form className="panel settings-form" onSubmit={save}><h2>项目授权策略</h2><p>保存后会在下一次激活或心跳续签时生效。</p><div className="form-grid"><label>心跳间隔<select name="heartbeat" defaultValue="180"><option value="60">1 分钟</option><option value="180">3 分钟</option><option value="300">5 分钟</option></select></label><label>授权租约<select name="lease" defaultValue="12"><option value="6">6 小时</option><option value="12">12 小时</option><option value="24">24 小时</option></select></label></div><div className="form-grid"><label>最大离线时间<select name="offline" defaultValue="24"><option value="0">必须在线</option><option value="12">12 小时</option><option value="24">24 小时</option><option value="72">72 小时</option></select></label><label>默认设备上限<input name="devices" type="number" min="1" max="20" defaultValue="1" /></label></div><label className="toggle-row"><span><strong>启用防重放</strong><small>校验时间戳、随机数与一次性挑战</small></span><input name="replay" type="checkbox" defaultChecked /></label><label className="toggle-row"><span><strong>高风险行为自动冻结</strong><small>达到风险阈值后停止签发新租约</small></span><input name="freeze" type="checkbox" defaultChecked /></label><label className="toggle-row"><span><strong>管理员敏感操作二次确认</strong><small>导出卡密、轮换密钥和删除项目时验证</small></span><input type="checkbox" defaultChecked /></label><div className="settings-actions"><button className="button primary">保存设置</button></div></form></div>;
}
