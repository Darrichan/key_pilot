import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(`http://localhost${pathname}`, { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders a protected KeyPilot administration shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<title>KeyPilot 授权中心<\/title>/i);
  assert.match(html, /KeyPilot/);
  assert.match(html, /正在验证管理员会话/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton|Your site is taking shape/i);
});

test("server-renders the responsive administrator login page", async () => {
  const response = await render("/login");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /欢迎回来/);
  assert.match(html, /登录管理后台/);
  assert.match(html, /HTTPS 安全连接/);
  assert.match(html, /autocomplete="current-password"/i);
});

test("ships product metadata and removes temporary preview assets", async () => {
  const [page, layout, packageJson, projectRoute, generatorRoute, licenseActionRoute, bootstrapRoute, auditRoute, authModule] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/projects/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/licenses/generate/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/licenses/action/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/bootstrap/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/admin/audit/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/auth.ts", import.meta.url), "utf8"),
  ]);
  assert.match(page, /api\/admin\/bootstrap/);
  assert.match(page, /project-table/);
  assert.match(page, /正在获取卡密/);
  assert.match(page, /activatedAt.*relativeTime/s);
  assert.match(page, /checked=\{allSelected\} onChange=\{toggleAll\}/);
  assert.match(page, /已选择 \{selectedCount\} 条/);
  assert.match(page, /批量冻结/);
  assert.match(page, /批量解冻/);
  assert.match(page, /批量作废/);
  assert.match(page, /编辑项目/);
  assert.match(page, /project-status/);
  assert.doesNotMatch(page, /item\.key === "security"[^\n]*<em>/);
  assert.match(page, /plan_id: planId/);
  assert.match(page, /api\/admin\/plans\?project_id/);
  assert.match(page, /api\/admin\/settings\?project_id/);
  assert.match(page, /event\.metaKey \|\| event\.ctrlKey/);
  assert.match(page, /调整项目策略/);
  assert.doesNotMatch(page, /className="more-button">•••/);
  assert.doesNotMatch(page, /<button disabled>‹/);
  assert.match(page, /pendingConfirmation/);
  assert.doesNotMatch(page, /window\.(confirm|alert|prompt)/);
  assert.doesNotMatch(page, /initialLicenses|initialProjects/);
  assert.match(page, /mobile-drawer/);
  assert.match(page, /永久删除项目/);
  assert.match(page, /confirmation_code/);
  assert.match(page, /function CustomSelect/);
  assert.doesNotMatch(page, /<select\b/i);
  assert.match(page, /批量启用/);
  assert.match(page, /批量停用/);
  assert.match(page, /每张卡设备上限/);
  assert.match(page, /留空后自动随机生成/);
  assert.match(page, /复制全部/);
  assert.match(page, /generated-code-area/);
  assert.doesNotMatch(page, /function downloadCodes/);
  assert.match(page, /编辑卡密套餐/);
  assert.match(page, /action: "change_plan"/);
  assert.match(page, /编辑到期时间/);
  assert.match(page, /action: "set_expiry"/);
  assert.match(page, /操作日志/);
  assert.match(page, /项目日志/);
  assert.match(page, /卡密日志/);
  assert.match(page, /卡密已复制/);
  assert.match(page, /codeRecoverable/);
  assert.match(page, /历史暗文/);
  assert.match(page, /device\.online \? "在线" : "离线"/);
  assert.match(projectRoute, /DEFAULT_DURATION_PLANS/);
  assert.match(generatorRoute, /requestedPrefix \|\| randomPrefix/);
  assert.match(generatorRoute, /max_devices: maxDevices/);
  assert.match(generatorRoute, /encryptLicenseCode\(code\)/);
  assert.match(licenseActionRoute, /body\.action === "change_plan"/);
  assert.match(licenseActionRoute, /body\.action === "set_expiry"/);
  assert.match(licenseActionRoute, /license\.set_expiry/);
  assert.match(licenseActionRoute, /UPDATE licenses SET plan_id/);
  assert.match(licenseActionRoute, /UPDATE sessions SET status = 'revoked'/);
  assert.match(bootstrapRoute, /heartbeat_seconds[\s\S]*AS online/);
  assert.match(bootstrapRoute, /decryptLicenseCode/);
  assert.match(bootstrapRoute, /code_recoverable/);
  assert.match(auditRoute, /resource_type IN \('project', 'license', 'license_batch'\)/);
  assert.match(auditRoute, /AS resource_label/);
  assert.match(authModule, /TRUST_OAI_AUTH_HEADERS === "true"/);
  assert.match(projectRoute, /DELETE FROM licenses WHERE project_id/);
  assert.match(page, /查看接入文档/);
  assert.match(page, /请求示例/);
  assert.match(page, /成功返回/);
  assert.match(page, /失败返回/);
  assert.match(page, /C#.*cURL.*JavaScript.*Lua/s);
  assert.match(layout, /KeyPilot 授权中心/);
  assert.match(layout, /\/og\.png/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  await assert.rejects(access(new URL("../app/_sites-preview/SkeletonPreview.tsx", import.meta.url)));
  await access(new URL("../public/og.png", import.meta.url));
  await access(new URL("../docs/openapi.yaml", import.meta.url));
  await access(new URL("../sdk/csharp/KeyPilot.Client/KeyPilot.Client.csproj", import.meta.url));
});
