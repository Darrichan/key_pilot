import assert from "node:assert/strict";
import { test } from "node:test";

const baseUrl = process.env.KEYPILOT_TEST_URL ?? "http://localhost:3000";
const adminAuth = process.env.KEYPILOT_ADMIN_AUTH;
let adminCookie = "";

test("project, card, activation and anti-replay flow", async () => {
  await authenticateAdmin();
  const initialBootstrap = await json("/api/admin/bootstrap", { method: "GET" });
  assert.equal(initialBootstrap.status, 200);
  const suffix = Date.now().toString(36).toUpperCase();
  const projectResponse = await json("/api/admin/projects", {
    method: "POST",
    body: { name: `API测试-${suffix}`, code: `TEST-${suffix}`, environment: "testing" },
  });
  assert.equal(projectResponse.status, 201);
  const { project, app_id: appId } = projectResponse.body;

  const plansResponse = await json(`/api/admin/plans?project_id=${encodeURIComponent(project.id)}`, { method: "GET" });
  assert.equal(plansResponse.status, 200);
  assert.deepEqual(new Set(plansResponse.body.plans.filter((plan) => plan.kind === "duration").map((plan) => plan.duration_days)), new Set([1, 30, 365]));

  const bulkDisable = await json("/api/admin/projects/bulk", { method: "POST", body: { project_ids: [project.id], action: "disable" } });
  assert.equal(bulkDisable.status, 200);
  assert.equal(bulkDisable.body.affected, 1);
  const bulkEnable = await json("/api/admin/projects/bulk", { method: "POST", body: { project_ids: [project.id], action: "enable" } });
  assert.equal(bulkEnable.status, 200);
  assert.equal(bulkEnable.body.affected, 1);

  const batchResponse = await json("/api/admin/licenses/generate", {
    method: "POST",
    body: { project_id: project.id, amount: 2, prefix: "", max_devices: 3 },
  });
  assert.equal(batchResponse.status, 201);
  assert.equal(batchResponse.body.codes.length, 2);
  assert.match(batchResponse.body.prefix, /^[A-Z2-9]{4}$/);
  assert.equal(batchResponse.body.max_devices, 3);

  const bootstrap = await json("/api/admin/bootstrap", { method: "GET" });
  assert.equal(bootstrap.status, 200);
  const visibleLicense = bootstrap.body.licenses.find((license) => license.id === batchResponse.body.licenses[0].id);
  assert.equal(visibleLicense.code, batchResponse.body.codes[0]);
  assert.equal(visibleLicense.code_recoverable, true);

  const annualPlan = plansResponse.body.plans.find((plan) => plan.duration_days === 365);
  const changePlan = await json("/api/admin/licenses/action", { method: "POST", body: { license_id: batchResponse.body.licenses[1].id, action: "change_plan", plan_id: annualPlan.id } });
  assert.equal(changePlan.status, 200);
  assert.equal(changePlan.body.plan.id, annualPlan.id);
  assert.equal(changePlan.body.plan.name, annualPlan.name);

  const manualExpiry = new Date(Date.now() + 45 * 86400000).toISOString();
  const changeExpiry = await json("/api/admin/licenses/action", { method: "POST", body: { license_id: batchResponse.body.licenses[1].id, action: "set_expiry", expires_at: manualExpiry } });
  assert.equal(changeExpiry.status, 200);
  assert.equal(changeExpiry.body.license.expires_at, manualExpiry);

  const audit = await json(`/api/admin/audit?project_id=${encodeURIComponent(project.id)}`, { method: "GET" });
  assert.equal(audit.status, 200);
  assert.ok(audit.body.logs.some((entry) => entry.action === "project.create"));
  assert.ok(audit.body.logs.some((entry) => entry.action === "license.generate"));
  assert.ok(audit.body.logs.some((entry) => entry.action === "license.set_expiry"));

  const installationId = `install-${crypto.randomUUID()}`;
  const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const challenge = await json("/api/v1/session/challenge", { method: "POST", body: { project_id: project.id, app_id: appId, installation_id: installationId } });
  assert.equal(challenge.status, 200);
  const timestamp = Math.floor(Date.now() / 1000);
  const canonical = `${project.id}\n${appId}\n${installationId}\n${challenge.body.data.nonce}\n${timestamp}`;
  const activationSignature = await sign(keyPair.privateKey, canonical);
  const activation = await json("/api/v1/licenses/activate", {
    method: "POST",
    body: {
      project_id: project.id, app_id: appId, card_code: batchResponse.body.codes[0], installation_id: installationId,
      device_name: "API-Test-Windows", fingerprint_hash: "test-fingerprint", device_public_key: publicKey,
      platform: "windows-wpf", os_version: "Windows 11", client_version: "1.0.0", timestamp,
      nonce: challenge.body.data.nonce, signature: activationSignature,
    },
  });
  assert.equal(activation.status, 200);
  assert.equal(activation.body.code, "LICENSE_ACTIVE");
  assert.ok(activation.body.data.lease);

  const heartbeatTimestamp = Math.floor(Date.now() / 1000);
  const heartbeatNonce = base64url(crypto.getRandomValues(new Uint8Array(24)));
  const heartbeatSignature = await sign(keyPair.privateKey, `${activation.body.data.session_id}\n${heartbeatTimestamp}\n${heartbeatNonce}`);
  const heartbeatBody = { project_id: project.id, session_id: activation.body.data.session_id, timestamp: heartbeatTimestamp, nonce: heartbeatNonce, signature: heartbeatSignature };
  const heartbeat = await json("/api/v1/session/heartbeat", { method: "POST", body: heartbeatBody });
  assert.equal(heartbeat.status, 200);
  assert.equal(heartbeat.body.code, "HEARTBEAT_OK");

  const replay = await json("/api/v1/session/heartbeat", { method: "POST", body: heartbeatBody });
  assert.equal(replay.status, 409);
  assert.equal(replay.body.code, "REQUEST_REPLAYED");

  const deviceId = activation.body.data.device_id;
  const deviceAction = (action) => json("/api/admin/devices/action", { method: "POST", body: { device_id: deviceId, action } });
  const activateAgain = async (installation, code) => {
    const proof = await json("/api/v1/session/challenge", {
      method: "POST", body: { project_id: project.id, app_id: appId, installation_id: installation },
    });
    assert.equal(proof.status, 200);
    const nonce = proof.body.data.nonce;
    const time = Math.floor(Date.now() / 1000);
    return json("/api/v1/licenses/activate", { method: "POST", body: {
      project_id: project.id, app_id: appId, installation_id: installation, card_code: code,
      client_version: "1.0.0", device_public_key: publicKey, timestamp: time, nonce,
      signature: await sign(keyPair.privateKey, [project.id, appId, installation, nonce, time].join("\n")),
    } });
  };
  assert.equal((await deviceAction("block")).status, 200);
  assert.equal((await activateAgain(installationId, batchResponse.body.codes[1])).body.code, "DEVICE_BLOCKED");
  assert.equal((await activateAgain(`${installationId}-reinstall`, batchResponse.body.codes[1])).body.code, "DEVICE_BLOCKED");
  assert.equal((await deviceAction("unbind")).status, 200);
  const blockedDevices = await json("/api/admin/bootstrap", { method: "GET" });
  assert.ok(blockedDevices.body.devices.some((device) => device.id === deviceId && device.block_only === 1));
  assert.equal((await deviceAction("unblock")).status, 200);
  const restored = await activateAgain(installationId, batchResponse.body.codes[0]);
  assert.equal(restored.status, 200);
  const restoredSessionId = restored.body.data.session_id;

  const freeze = await json("/api/admin/licenses/action", { method: "POST", body: { license_id: batchResponse.body.licenses[0].id, action: "freeze" } });
  assert.equal(freeze.status, 200);
  const revokedTimestamp = Math.floor(Date.now() / 1000);
  const revokedNonce = base64url(crypto.getRandomValues(new Uint8Array(24)));
  const revokedSignature = await sign(keyPair.privateKey, `${restoredSessionId}\n${revokedTimestamp}\n${revokedNonce}`);
  const revokedHeartbeat = await json("/api/v1/session/heartbeat", { method: "POST", body: { project_id: project.id, session_id: restoredSessionId, timestamp: revokedTimestamp, nonce: revokedNonce, signature: revokedSignature } });
  assert.equal(revokedHeartbeat.status, 403);
  assert.equal(revokedHeartbeat.body.code, "SESSION_REVOKED");

  const settings = await json("/api/admin/settings", { method: "PUT", body: { project_id: project.id, heartbeat_seconds: 120, lease_hours: 6, offline_grace_hours: 12, max_devices: 2, replay_protection: true, auto_freeze_risk: true } });
  assert.equal(settings.status, 200);

  const deletion = await json("/api/admin/projects", { method: "DELETE", body: { project_id: project.id, confirmation_code: project.code } });
  assert.equal(deletion.status, 200);
  assert.equal(deletion.body.deleted.id, project.id);
  const deletedLicenseAction = await json("/api/admin/licenses/action", { method: "POST", body: { license_id: batchResponse.body.licenses[1].id, action: "freeze" } });
  assert.equal(deletedLicenseAction.status, 404);
  assert.equal(deletedLicenseAction.body.code, "LICENSE_NOT_FOUND");
  const deletedProjectChallenge = await json("/api/v1/session/challenge", { method: "POST", body: { project_id: project.id, app_id: appId, installation_id: `${installationId}-deleted` } });
  assert.equal(deletedProjectChallenge.status, 404);
});

async function json(path, options) {
  const adminHeaders = path.startsWith("/api/admin/") && adminCookie
    ? { cookie: adminCookie, origin: baseUrl }
    : {};
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method,
    headers: { "content-type": "application/json", ...adminHeaders },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

async function authenticateAdmin() {
  if (!adminAuth) return;
  const separator = adminAuth.indexOf(":");
  assert.ok(separator > 0, "KEYPILOT_ADMIN_AUTH must use username:password");
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl },
    body: JSON.stringify({ username: adminAuth.slice(0, separator), password: adminAuth.slice(separator + 1) }),
  });
  assert.equal(response.status, 200);
  adminCookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  assert.match(adminCookie, /^keypilot_admin_session=/);
}

async function sign(privateKey, message) {
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, new TextEncoder().encode(message));
  return base64url(new Uint8Array(signature));
}

function base64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}
