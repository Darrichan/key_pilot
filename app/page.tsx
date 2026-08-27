"use client";

import { FormEvent, useMemo, useState } from "react";

type NavKey = "overview" | "projects" | "licenses" | "devices" | "openapi" | "security" | "settings";

type Project = {
  id: string;
  name: string;
  code: string;
  apps: number;
  licenses: number;
  status: "运行中" | "测试中";
  color: string;
};

type LicenseRow = {
  code: string;
  project: string;
  plan: string;
  device: string;
  expires: string;
  status: "已激活" | "未激活" | "即将到期" | "已冻结";
};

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
  { id: "prj_01HQ8M2K9F", name: "星图数据助手", code: "STAR-DESK", apps: 3, licenses: 12840, status: "运行中", color: "#2764ff" },
  { id: "prj_01HQ9A7P3D", name: "灵犀自动化", code: "LINGXI-AUTO", apps: 2, licenses: 6318, status: "运行中", color: "#7c4dff" },
  { id: "prj_01HR1B4C8Q", name: "Lua 工具箱", code: "LUA-TOOLS", apps: 1, licenses: 860, status: "测试中", color: "#0ca678" },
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
  const currentProject = projects.find((project) => project.id === projectId) ?? projects[0];
  const [title, subtitle] = pageTitles[activeNav];

  const filteredLicenses = useMemo(() => licenses.filter((item) => {
    const matchesQuery = `${item.code}${item.project}${item.plan}${item.device}`.toLowerCase().includes(query.toLowerCase());
    return matchesQuery && (licenseFilter === "全部" || item.status === licenseFilter);
  }), [licenses, query, licenseFilter]);

  function switchNav(key: NavKey) {
    setActiveNav(key);
    setMobileMenu(false);
    setQuery("");
  }

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") || "新项目");
    const code = String(form.get("code") || "NEW-PROJECT").toUpperCase();
    const project: Project = {
      id: `prj_${Date.now().toString(36).toUpperCase()}`,
      name,
      code,
      apps: 0,
      licenses: 0,
      status: "测试中",
      color: "#ef7b45",
    };
    setProjects((items) => [...items, project]);
    setProjectId(project.id);
    setModal(null);
    setActiveNav("projects");
    showToast(`项目「${name}」已创建`);
  }

  function generateBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = Number(form.get("amount") || 100);
    const plan = String(form.get("plan") || "专业版 · 年卡");
    setLicenses((items) => [{
      code: `${currentProject.code.slice(0, 4)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}-••••-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      project: currentProject.name,
      plan,
      device: "未绑定",
      expires: "激活后开始计时",
      status: "未激活",
    }, ...items]);
    setModal(null);
    setActiveNav("licenses");
    showToast(`已生成 ${amount} 张卡密，可前往批次记录导出`);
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
        <div><strong>超级管理员</strong><small>admin@keypilot.cn</small></div>
        <button aria-label="打开账户菜单">•••</button>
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
            <div><span className="eyebrow">{currentProject.code} · 正式环境</span><h1>{title}</h1><p>{subtitle}</p></div>
            <div className="heading-actions">
              <button className="button secondary" onClick={() => showToast("报表已开始生成")}>导出报表</button>
              <button className="button primary" onClick={() => setModal(activeNav === "projects" ? "project" : "batch")}>{activeNav === "projects" ? "+ 创建项目" : "+ 生成卡密"}</button>
            </div>
          </section>

          {activeNav === "overview" && <Overview onNavigate={switchNav} />}
          {activeNav === "projects" && <ProjectsView projects={projects} onCreate={() => setModal("project")} />}
          {activeNav === "licenses" && <LicensesView rows={filteredLicenses} filter={licenseFilter} setFilter={setLicenseFilter} onGenerate={() => setModal("batch")} />}
          {activeNav === "devices" && <DevicesView />}
          {activeNav === "openapi" && <OpenApiView project={currentProject} onCopy={() => showToast("示例请求已复制")}/>} 
          {activeNav === "security" && <SecurityView />}
          {activeNav === "settings" && <SettingsView onSave={() => showToast("设置已保存并立即生效")} />}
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

function Overview({ onNavigate }: { onNavigate: (key: NavKey) => void }) {
  const metrics = [
    { label: "有效授权", value: "20,018", delta: "+8.4%", note: "较上月", icon: "⌁", tone: "blue" },
    { label: "今日激活", value: "386", delta: "+12.6%", note: "昨日同期", icon: "↗", tone: "purple" },
    { label: "在线设备", value: "1,284", delta: "96.8%", note: "心跳正常", icon: "▣", tone: "green" },
    { label: "风险阻断", value: "23", delta: "-18.2%", note: "近 24 小时", icon: "◇", tone: "orange" },
  ];
  const chart = [32, 47, 39, 58, 52, 66, 61, 74, 69, 84, 77, 92, 86, 94];
  return <>
    <section className="metric-grid">
      {metrics.map((metric) => <article className="metric-card" key={metric.label}><div className={`metric-icon ${metric.tone}`}>{metric.icon}</div><div className="metric-copy"><span>{metric.label}</span><strong>{metric.value}</strong><small><b>{metric.delta}</b> {metric.note}</small></div></article>)}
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
        {initialLicenses.slice(0, 4).map((row, index) => <tr key={row.code}><td><code>{row.code}</code></td><td><strong>{row.project}</strong><small>{row.plan}</small></td><td>{row.device}</td><td>{index === 0 ? "刚刚" : `${index * 7} 分钟前`}</td><td><StatusBadge status={row.status} /></td></tr>)}
      </tbody></table></div>
    </section>
  </>;
}

function ProjectsView({ projects, onCreate }: { projects: Project[]; onCreate: () => void }) {
  return <section className="project-grid">
    {projects.map((project) => <article className="project-card" key={project.id}>
      <div className="project-card-top"><span className="project-monogram" style={{ background: project.color }}>{project.name.slice(0, 1)}</span><StatusBadge status={project.status} /></div>
      <h2>{project.name}</h2><code>{project.id}</code>
      <div className="project-stats"><span><strong>{project.apps}</strong>客户端</span><span><strong>{project.licenses.toLocaleString()}</strong>授权</span></div>
      <div className="project-meta"><span>{project.code}</span><button>进入项目 →</button></div>
    </article>)}
    <button className="project-card add-project" onClick={onCreate}><span>＋</span><strong>创建新项目</strong><small>建立独立的授权与风控空间</small></button>
  </section>;
}

function LicensesView({ rows, filter, setFilter, onGenerate }: { rows: LicenseRow[]; filter: string; setFilter: (value: string) => void; onGenerate: () => void }) {
  return <section className="panel license-panel">
    <div className="license-toolbar"><div className="filter-tabs">{["全部", "已激活", "未激活", "即将到期", "已冻结"].map((item) => <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item}</button>)}</div><button className="button primary compact" onClick={onGenerate}>+ 生成批次</button></div>
    <div className="table-scroll"><table className="license-table"><thead><tr><th><input type="checkbox" aria-label="全选" /></th><th>卡密</th><th>所属项目</th><th>套餐</th><th>绑定设备</th><th>有效期</th><th>状态</th><th /></tr></thead><tbody>
      {rows.map((row) => <tr key={row.code}><td><input type="checkbox" aria-label={`选择 ${row.code}`} /></td><td><code>{row.code}</code></td><td>{row.project}</td><td>{row.plan}</td><td>{row.device}</td><td>{row.expires}</td><td><StatusBadge status={row.status} /></td><td><button className="more-button" aria-label="更多操作">•••</button></td></tr>)}
    </tbody></table></div>
    {!rows.length && <div className="empty-state"><span>⌕</span><strong>没有匹配的卡密</strong><small>换一个关键词或状态试试</small></div>}
    <div className="pagination"><span>共 {rows.length} 条记录</span><div><button disabled>‹</button><button className="active">1</button><button>2</button><button>3</button><button>›</button></div></div>
  </section>;
}

function DevicesView() {
  return <div className="split-layout"><section className="panel device-panel"><div className="panel-head"><div><h2>在线设备</h2><p>当前共有 1,284 台设备保持授权心跳</p></div><span className="live-indicator"><i />实时更新</span></div><div className="device-list">{devices.map((device) => <article key={device.name}><div className="device-icon">▣</div><div className="device-main"><strong>{device.name}</strong><span>{device.owner} · {device.project}</span></div><div className="device-os"><strong>{device.os}</strong><span>{device.seen}</span></div><StatusBadge status={device.risk} /><button className="more-button">•••</button></article>)}</div></section><aside className="panel lease-card"><span className="eyebrow">LEASE POLICY</span><h2>授权租约策略</h2><p>短期租约让被冻结或被破解的客户端快速失效。</p><div className="lease-value"><strong>12</strong><span>小时<br/>默认租约</span></div><dl><div><dt>心跳间隔</dt><dd>3 分钟</dd></div><div><dt>最大离线</dt><dd>24 小时</dd></div><div><dt>单卡设备</dt><dd>1 台</dd></div></dl><button className="button secondary full">调整项目策略</button></aside></div>;
}

function OpenApiView({ project, onCopy }: { project: Project; onCopy: () => void }) {
  return <div className="api-layout"><section className="panel api-intro"><div className="api-tag">API v1 · 稳定</div><h2>用同一种协议，接入任何语言</h2><p>所有客户端使用 HTTPS + JSON。Project ID、App ID、时间戳、随机数与设备签名共同确定请求身份。</p><div className="api-project"><span>当前 Project ID</span><code>{project.id}</code><button onClick={onCopy}>复制</button></div><div className="language-list"><span>C#</span><span>Lua</span><span>C++</span><span>Go</span><span>Java</span><span>Rust</span></div></section><section className="panel endpoint-panel"><div className="panel-head"><div><h2>客户端授权接口</h2><p>Base URL · https://api.keypilot.cn</p></div><button className="button secondary compact">查看文档</button></div>{endpoints.map((endpoint) => <article className="endpoint" key={endpoint.path}><b className={endpoint.method === "GET" ? "get" : "post"}>{endpoint.method}</b><code>{endpoint.path}</code><div><strong>{endpoint.title}</strong><span>{endpoint.desc}</span></div><button>›</button></article>)}</section><section className="panel request-panel"><div className="panel-head"><div><h2>统一请求头</h2><p>任何语言均需携带相同的项目上下文</p></div><button className="link-button" onClick={onCopy}>复制示例</button></div><pre>{`X-Project-Id: ${project.id}\nX-Environment-Id: env_production\nX-App-Id: app_windows_wpf\nX-Client-Version: 2.4.0\nX-Timestamp: 1787800000\nX-Nonce: 8f3c...91ad\nX-Key-Id: device-key-v1\nX-Signature: MEUCIQ...`}</pre></section></div>;
}

function SecurityView() {
  return <div className="security-view"><section className="security-hero"><div><span className="eyebrow">SECURITY CENTER</span><h2>风险可见，授权可控</h2><p>近24小时自动检查了 18,642 次授权请求，已阻断 23 次高风险行为。</p></div><div className="shield-visual"><span>92</span><small>安全分</small></div></section><section className="panel"><div className="panel-head"><div><h2>最近安全事件</h2><p>按照风险等级自动执行对应处置策略</p></div><button className="button secondary compact">配置规则</button></div><div className="event-list">{securityEvents.map((event) => <article key={event.title}><StatusBadge status={event.level} /><div><strong>{event.title}</strong><span>{event.meta}</span></div><time>{event.time}</time><b>{event.action}</b><button className="more-button">•••</button></article>)}</div></section></div>;
}

function SettingsView({ onSave }: { onSave: () => void }) {
  return <div className="settings-layout"><aside className="settings-nav"><button className="active">通用设置</button><button>授权策略</button><button>管理员安全</button><button>通知与 Webhook</button><button>数据与备份</button></aside><section className="panel settings-form"><h2>平台通用设置</h2><p>这些设置会作为新项目的默认值，已有项目不会自动覆盖。</p><label>平台名称<input defaultValue="KeyPilot 授权中心" /></label><div className="form-grid"><label>默认心跳间隔<select defaultValue="3"><option value="3">3 分钟</option><option value="5">5 分钟</option></select></label><label>默认授权租约<select defaultValue="12"><option value="12">12 小时</option><option value="24">24 小时</option></select></label></div><label className="toggle-row"><span><strong>新项目默认启用防重放</strong><small>校验时间戳、随机数与请求序号</small></span><input type="checkbox" defaultChecked /></label><label className="toggle-row"><span><strong>高风险行为自动冻结</strong><small>达到风险阈值后停止签发新租约</small></span><input type="checkbox" defaultChecked /></label><label className="toggle-row"><span><strong>管理员敏感操作二次确认</strong><small>导出卡密、轮换密钥和删除项目时验证</small></span><input type="checkbox" defaultChecked /></label><div className="settings-actions"><button className="button primary" onClick={onSave}>保存设置</button></div></section></div>;
}
