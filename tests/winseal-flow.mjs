import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const b64url = (value) => Buffer.from(value).toString("base64url");
const post = (route, body) => route(new Request("http://127.0.0.1/api", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}));
const timestamp = () => Math.floor(Date.now() / 1000);
const sign = async (key, message) => b64url(await crypto.subtle.sign(
  { name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(message)));

test("KeyPilot device grants, cloud-only execution and project-wide device blocks", async () => {
  const work = await mkdtemp(join(tmpdir(), "keypilot-winseal-"));
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  const DB = {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      const bound = (params) => ({
        bind: (...args) => bound(args),
        first: async () => stmt.get(...params) ?? null,
        execute: () => ({ meta: { changes: Number(stmt.run(...params).changes) } }),
        run: async () => bound(params).execute(),
        all: async () => ({ results: stmt.all(...params) }),
      });
      return bound([]);
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const testEnv = { DB };
  globalThis[Symbol.for("keypilot.winseal.test.env")] = testEnv;

  try {
    const bundled = join(work, "routes.mjs");
    await build({
      stdin: { resolveDir: root, contents: `
        export { POST as activate } from './app/api/v1/licenses/activate/route.ts';
        export { POST as challenge } from './app/api/v1/session/challenge/route.ts';
        export { POST as open } from './app/api/v1/session/open/route.ts';
        export { POST as heartbeat } from './app/api/v1/session/heartbeat/route.ts';
        export { POST as grant } from './app/api/v1/core/grant/route.ts';
        export { POST as execute } from './app/api/v1/core/execute/route.ts';
        export { POST as action } from './app/api/admin/licenses/action/route.ts';
        export { POST as deviceAction } from './app/api/admin/devices/action/route.ts';
        export { GET as bootstrap } from './app/api/admin/bootstrap/route.ts';
        export { ensureDatabase } from './lib/database.ts';
        export { hashLicense } from './lib/crypto.ts';
      ` },
      bundle: true, platform: "node", format: "esm", outfile: bundled, tsconfig: join(root, "tsconfig.json"),
      plugins: [{ name: "isolated-d1", setup(plugin) {
        plugin.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "workers", namespace: "test-env" }));
        plugin.onLoad({ filter: /.*/, namespace: "test-env" }, () => ({
          contents: 'export const env = globalThis[Symbol.for("keypilot.winseal.test.env")];',
        }));
      } }],
    });
    const routes = await import(pathToFileURL(bundled).href);
    await routes.ensureDatabase();

    const project = "proj_winseal_test";
    const app = "app_winseal_test";
    const created = new Date().toISOString();
    const code = b64url(crypto.getRandomValues(new Uint8Array(24)));
    const hash = await routes.hashLicense(project, code);
    sqlite.prepare("INSERT INTO projects (id, owner_user_id, name, code, created_at, updated_at) VALUES(?, 'local-admin', 'Test', 'TEST', ?, ?)").run(project, created, created);
    sqlite.prepare("INSERT INTO apps (id, project_id, name, platform, created_at, updated_at) VALUES(?, ?, 'Test', 'windows', ?, ?)").run(app, project, created, created);
    sqlite.prepare("INSERT INTO plans (id, project_id, name, duration_days, max_devices, entitlements, created_at, updated_at) VALUES('plan_test', ?, 'Test', 1, 3, ?, ?, ?)").run(project, '["winseal:core"]', created, created);
    sqlite.prepare("INSERT INTO licenses (id, project_id, plan_id, batch_id, code_hash, code_masked, max_devices, created_at, updated_at) VALUES('license_test', ?, 'plan_test', 'batch_test', ?, 'TEST', 3, ?, ?)").run(project, hash, created, created);

    const issuer = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const digest = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
    const contentKey = crypto.getRandomValues(new Uint8Array(32));

    async function proof(device, signing, projectId = project, appId = app) {
      const challenge = await post(routes.challenge, { project_id: projectId, app_id: appId, installation_id: device });
      assert.equal(challenge.status, 200);
      const { nonce } = (await challenge.json()).data;
      const time = timestamp();
      return {
        project_id: projectId, app_id: appId, installation_id: device, client_version: "1.0.0", timestamp: time, nonce,
        signature: await sign(signing.privateKey, [projectId, appId, device, nonce, time].join("\n")),
      };
    }

    async function activate(device, signing, card = code, projectId = project, appId = app) {
      return post(routes.activate, {
        ...await proof(device, signing, projectId, appId), card_code: card,
        device_public_key: await crypto.subtle.exportKey("jwk", signing.publicKey),
      });
    }

    const signingKey = () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const rsaKey = () => crypto.subtle.generateKey({
      name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256",
    }, true, ["encrypt", "decrypt"]);
    const [signA, signB, rsaA, rsaB] = await Promise.all([signingKey(), signingKey(), rsaKey(), rsaKey()]);
    const pubA = b64url(await crypto.subtle.exportKey("spki", rsaA.publicKey));
    const pubB = b64url(await crypto.subtle.exportKey("spki", rsaB.publicKey));

    async function check(response, status, code) {
      assert.equal(response.status, status, "unexpected response status for " + code);
      const body = await response.json();
      assert.equal(body.code, code);
      return body.data;
    }
    const deviceA = await check(await activate("device-a", signA), 200, "LICENSE_ACTIVE");
    const sessionA = deviceA.session_id;
    const sessionB = (await check(await activate("device-b", signB), 200, "LICENSE_ACTIVE")).session_id;
    await check(await activate("device-a", signB), 409, "DEVICE_KEY_CHANGED");

    function release(coreDigest, key, privateKey) {
      return {
        project_id: project, app_id: app, core_sha256: coreDigest, entitlement: "winseal:core",
        content_key: b64url(key), issuer_pkcs8: b64url(privateKey),
      };
    }
    const releases = [release(digest, contentKey, await crypto.subtle.exportKey("pkcs8", issuer.privateKey))];
    let serverPack, serverKey;
    const serverFixture = process.env.KEYPILOT_WINSEAL_SERVER_FIXTURE;
    if (serverFixture) {
      [serverPack, serverKey] = await Promise.all(["core.wsc", "content.key"].map((name) => readFile(join(serverFixture, name))));
    } else {
      // Binary form of WinSeal's sample.policy, sealed with a fresh key and nonce.
      const program = Buffer.from([2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 7, 2, 1, 2, 0, 1, 137, 0, 0, 0, 0, 0, 0, 0, 5, 2, 1, 3, 8, 9]);
      serverKey = crypto.getRandomValues(new Uint8Array(32));
      const cipher = await crypto.subtle.importKey("raw", serverKey, "AES-GCM", false, ["encrypt"]);
      const header = Buffer.alloc(40);
      header.write("WSCLOUD1");
      header[8] = 2;
      header.set(crypto.getRandomValues(new Uint8Array(12)), 24);
      header.writeUInt32LE(program.length, 36);
      const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv: header.subarray(24, 36), additionalData: header }, cipher, program);
      serverPack = Buffer.concat([header, Buffer.from(ciphertext)]);
    }
    const serverDigest = createHash("sha256").update(serverPack).digest("hex");
    const serverRelease = { project_id: project, app_id: app, core_sha256: serverDigest, entitlement: "winseal:core",
      mode: "server", content_key: b64url(serverKey), argument_count: 2, package_secrets: ["WINSEAL_PACKAGE_QA_A", "WINSEAL_PACKAGE_QA_B"] };
    releases.push(serverRelease);
    const publicEncoding = b64url(serverPack);
    testEnv.WINSEAL_PACKAGE_QA_A = publicEncoding.slice(0, 33);
    testEnv.WINSEAL_PACKAGE_QA_B = publicEncoding.slice(33);
    testEnv.WINSEAL_CORE_RELEASES = JSON.stringify(releases);

    async function requestBody(signing, session, devicePub, coreDigest = digest, projectId = project, appId = app) {
      const time = timestamp();
      const nonce = b64url(crypto.getRandomValues(new Uint8Array(24)));
      const canonical = ["KEYPILOT-WINSEAL-GRANT-V1", projectId, appId, session, time, nonce, coreDigest, devicePub].join("\n");
      return { project_id: projectId, app_id: appId, session_id: session, timestamp: time, nonce,
        core_sha256: coreDigest, device_public_key: devicePub, signature: await sign(signing.privateKey, canonical) };
    }
    async function executeBody(signing, session, inputs = ["3", "4"], coreDigest = serverDigest) {
      const time = timestamp();
      const nonce = b64url(crypto.getRandomValues(new Uint8Array(24)));
      const canonical = ["KEYPILOT-WINSEAL-EXECUTE-V1", project, app, session, time, nonce, coreDigest, ...inputs].join("\n");
      return { project_id: project, app_id: app, session_id: session, timestamp: time, nonce,
        core_sha256: coreDigest, arguments: inputs, signature: await sign(signing.privateKey, canonical) };
    }

    const onlineBody = await executeBody(signA, sessionA);
    const executed = await post(routes.execute, onlineBody);
    assert.equal(executed.headers.get("cache-control"), "no-store");
    assert.deepEqual(await check(executed, 200, "CORE_EXECUTE_OK"), { result: "415" });
    await check(await post(routes.execute, onlineBody), 409, "REQUEST_REPLAYED");
    await check(await post(routes.execute, { ...onlineBody, arguments: ["3", "5"] }), 401, "SIGNATURE_INVALID");
    await check(await post(routes.execute, await executeBody(signB, sessionA)), 401, "SIGNATURE_INVALID");
    const anonymous = await post(routes.execute, { ...onlineBody, session_id: "missing" });
    await check(anonymous, 404, "SESSION_NOT_FOUND");
    const max = "9223372036854775807";
    const min = "-9223372036854775808";
    const largest = await check(await post(routes.execute, await executeBody(signA, sessionA, [min, max])), 200, "CORE_EXECUTE_OK");
    assert.equal(largest.result, max);
    const overflow = await check(await post(routes.execute, await executeBody(signA, sessionA, [max, max])), 200, "CORE_EXECUTE_OK");
    assert.equal(overflow.result, "-138");
    await check(await post(routes.execute, await executeBody(signA, sessionA, ["9223372036854775808", "0"])), 400, "CORE_ARGUMENTS");
    await check(await post(routes.execute, await executeBody(signA, sessionA, ["3"])), 400, "CORE_ARGUMENTS");
    await check(await post(routes.grant, await requestBody(signA, sessionA, pubA, serverDigest)), 403, "CORE_MODE_MISMATCH");
    await check(await post(routes.execute, await executeBody(signA, sessionA, ["3", "4"], digest)), 403, "CORE_MODE_MISMATCH");
    testEnv.WINSEAL_CLOUD_ONLY_PROJECTS = JSON.stringify([project]);
    await check(await post(routes.grant, await requestBody(signA, sessionA, pubA)), 403, "CORE_MODE_MISMATCH");
    assert.deepEqual(await check(await post(routes.execute, await executeBody(signA, sessionA)), 200, "CORE_EXECUTE_OK"), { result: "415" });
    testEnv.WINSEAL_CLOUD_ONLY_PROJECTS = "[";
    await check(await post(routes.grant, await requestBody(signA, sessionA, pubA)), 503, "CORE_CONFIGURATION_INVALID");
    delete testEnv.WINSEAL_CLOUD_ONLY_PROJECTS;

    if (Buffer.from(serverPack).subarray(0, 8).toString("ascii") === "WSCLOUD1") {
      serverRelease.argument_count = 3;
      testEnv.WINSEAL_CORE_RELEASES = JSON.stringify(releases);
      await check(await post(routes.execute, await executeBody(signA, sessionA, ["3", "4", "5"])), 503, "CORE_CONFIGURATION_INVALID");
      serverRelease.argument_count = 2;
      testEnv.WINSEAL_CORE_RELEASES = JSON.stringify(releases);
    }

    sqlite.prepare("UPDATE plans SET entitlements='[]' WHERE id='plan_test'").run();
    await check(await post(routes.execute, await executeBody(signA, sessionA)), 403, "CORE_ENTITLEMENT_REQUIRED");
    sqlite.prepare("UPDATE plans SET entitlements=? WHERE id='plan_test'").run('["winseal:core"]');
    const correctChunk = testEnv.WINSEAL_PACKAGE_QA_A;
    testEnv.WINSEAL_PACKAGE_QA_A = "A" + correctChunk.slice(1);
    await check(await post(routes.execute, await executeBody(signA, sessionA)), 503, "CORE_CONFIGURATION_INVALID");
    testEnv.WINSEAL_PACKAGE_QA_A = correctChunk;
    const correctKey = serverRelease.content_key;
    serverRelease.content_key = b64url(crypto.getRandomValues(new Uint8Array(32)));
    testEnv.WINSEAL_CORE_RELEASES = JSON.stringify(releases);
    await check(await post(routes.execute, await executeBody(signA, sessionA)), 503, "CORE_CONFIGURATION_INVALID");
    serverRelease.content_key = correctKey;
    testEnv.WINSEAL_CORE_RELEASES = JSON.stringify(releases);

    async function grant(body) {
      const response = await post(routes.grant, body);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return check(response, 200, "CORE_GRANT_OK");
    }

    async function verifyCard(data, owner, other) {
      const card = Buffer.from(data.card, "base64url");
      assert.equal(card.length, 368);
      assert.equal(card.subarray(0, 8).toString(), "WSCARD1\0");
      assert.equal(card.subarray(16, 48).toString("hex"), digest);
      assert.equal(Number(card.readBigUInt64LE(8)), Date.parse(data.expires_at) / 1000);
      assert.ok(Number(card.readBigUInt64LE(8)) - data.server_time <= 300);
      assert.ok(Number(card.readBigUInt64LE(8)) > data.server_time);
      assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, issuer.publicKey, card.subarray(304), card.subarray(0, 304)));
      assert.deepEqual(Buffer.from(await crypto.subtle.decrypt({ name: "RSA-OAEP" }, owner.privateKey, card.subarray(48, 304))), Buffer.from(contentKey));
      await assert.rejects(() => crypto.subtle.decrypt({ name: "RSA-OAEP" }, other.privateKey, card.subarray(48, 304)));
    }
    const bodyA = await requestBody(signA, sessionA, pubA);
    await verifyCard(await grant(bodyA), rsaA, rsaB);
    await verifyCard(await grant(await requestBody(signB, sessionB, pubB)), rsaB, rsaA);
    await check(await post(routes.grant, bodyA), 409, "REQUEST_REPLAYED");
    const parallelBody = await requestBody(signA, sessionA, pubA);
    const parallelResults = await Promise.all([post(routes.grant, parallelBody), post(routes.grant, parallelBody)]);
    assert.deepEqual(parallelResults.map(({ status }) => status).sort(), [200, 409]);
    const otherDigest = "0".repeat(64);
    await check(await post(routes.grant, { ...bodyA, core_sha256: otherDigest }), 401, "SIGNATURE_INVALID");
    await check(await post(routes.grant, await requestBody(signA, sessionA, pubA, otherDigest)), 403, "CORE_RELEASE_DENIED");
    await check(await post(routes.grant, await requestBody(signA, sessionA, pubB)), 403, "CORE_DEVICE_KEY_MISMATCH");

    sqlite.prepare("UPDATE plans SET entitlements = '[]' WHERE id = 'plan_test'").run();
    await check(await post(routes.grant, await requestBody(signA, sessionA, pubA)), 403, "CORE_ENTITLEMENT_REQUIRED");
    sqlite.prepare("UPDATE plans SET entitlements = ? WHERE id = 'plan_test'").run('["winseal:core"]');
    const earlierExpiry = new Date((timestamp() + 90) * 1000).toISOString();
    sqlite.prepare("UPDATE sessions SET lease_expires_at = ? WHERE id = ?").run(earlierExpiry, sessionA);
    assert.equal((await grant(await requestBody(signA, sessionA, pubA))).expires_at, earlierExpiry);
    sqlite.prepare("UPDATE sessions SET lease_expires_at = ? WHERE id = ?").run(created, sessionA);
    await check(await post(routes.grant, await requestBody(signA, sessionA, pubA)), 403, "CORE_SESSION_EXPIRED");
    const heartbeatTime = timestamp();
    const heartbeatNonce = b64url(crypto.getRandomValues(new Uint8Array(24)));
    const heartbeat = await post(routes.heartbeat, { project_id: project, session_id: sessionA, timestamp: heartbeatTime,
      nonce: heartbeatNonce, signature: await sign(signA.privateKey, [sessionA, heartbeatTime, heartbeatNonce].join("\n")) });
    await check(heartbeat, 200, "HEARTBEAT_OK");
    await grant(await requestBody(signA, sessionA, pubA));

    const fixture = process.env.KEYPILOT_WINSEAL_NATIVE_FIXTURE;
    if (fixture) {
      const [pack, key, privateKey, devicePub] = await Promise.all(
        ["core.wsc", "content.key", "issuer.p8", "device.pub"].map((name) => readFile(join(fixture, name))));
      const coreDigest = createHash("sha256").update(pack).digest("hex");
      releases.push(release(coreDigest, key, privateKey));
      testEnv.WINSEAL_CORE_RELEASES = JSON.stringify(releases);
      const signing = await signingKey();
      const session = (await check(await activate("device-windows", signing), 200, "LICENSE_ACTIVE")).session_id;
      const data = await grant(await requestBody(signing, session, b64url(devicePub), coreDigest));
      await writeFile(join(fixture, "card.wcard"), Buffer.from(data.card, "base64url"), { mode: 0o600 });
    }

    const card2 = b64url(crypto.getRandomValues(new Uint8Array(24)));
    const insertCard = sqlite.prepare("INSERT INTO licenses (id, project_id, plan_id, batch_id, code_hash, code_masked, max_devices, created_at, updated_at) VALUES(?, ?, ?, 'batch_test', ?, 'TEST', 3, ?, ?)");
    await insertCard.run("second_test", project, "plan_test", await routes.hashLicense(project, card2), created, created);
    const alias = await check(await activate("device-a-alias", signA, card2), 200, "LICENSE_ACTIVE");
    const action = (device, name) => post(routes.deviceAction, { device_id: device, action: name });
    const blockResult = await action(deviceA.device_id, "block");
    assert.equal(blockResult.status, 200, JSON.stringify(await blockResult.json()));
    const revoked = sqlite.prepare("SELECT COUNT(*) AS count FROM sessions WHERE id IN (?, ?) AND status = 'revoked'");
    assert.equal(revoked.get(sessionA, alias.session_id).count, 2);
    await check(await post(routes.grant, await requestBody(signA, sessionA, pubA)), 403, "DEVICE_BLOCKED");
    await check(await post(routes.execute, await executeBody(signA, sessionA)), 403, "DEVICE_BLOCKED");
    await check(await post(routes.grant, await requestBody(signA, alias.session_id, pubA)), 403, "DEVICE_BLOCKED");
    await check(await post(routes.open, await proof("device-a-alias", signA)), 403, "DEVICE_BLOCKED");
    const deniedNonce = b64url(crypto.getRandomValues(new Uint8Array(24)));
    const deniedTime = timestamp();
    await check(await post(routes.heartbeat, { project_id: project, session_id: sessionA, timestamp: deniedTime, nonce: deniedNonce,
      signature: await sign(signA.privateKey, [sessionA, deniedTime, deniedNonce].join("\n")) }), 403, "DEVICE_BLOCKED");
    await check(await activate("device-a", signB, card2), 403, "DEVICE_BLOCKED");
    await check(await activate("device-a-reinstalled", signA, card2), 403, "DEVICE_BLOCKED");
    await grant(await requestBody(signB, sessionB, pubB));

    const project2 = "proj_independent";
    const app2 = "app_independent";
    sqlite.prepare("INSERT INTO projects (id, owner_user_id, name, code, created_at, updated_at) VALUES(?, 'local-admin', 'Other', 'OTHER', ?, ?)").run(project2, created, created);
    sqlite.prepare("INSERT INTO apps (id, project_id, name, platform, created_at, updated_at) VALUES(?, ?, 'Other', 'windows', ?, ?)").run(app2, project2, created, created);
    sqlite.prepare("INSERT INTO plans (id, project_id, name, duration_days, created_at, updated_at) VALUES('plan_independent', ?, 'Other', 1, ?, ?)").run(project2, created, created);
    insertCard.run("other_test", project2, "plan_independent", await routes.hashLicense(project2, card2), created, created);
    const other = await check(await activate("device-a", signA, card2, project2, app2), 200, "LICENSE_ACTIVE");
    testEnv.WINSEAL_CORE_RELEASES = JSON.stringify([...releases, {
      ...release(serverDigest, serverKey, await crypto.subtle.exportKey("pkcs8", issuer.privateKey)),
      project_id: project2, app_id: app2,
    }]);
    await check(await post(routes.grant, await requestBody(signA, other.session_id, pubA, serverDigest, project2, app2)), 403, "CORE_MODE_MISMATCH");
    testEnv.WINSEAL_CORE_RELEASES = JSON.stringify(releases);

    assert.equal((await action(deviceA.device_id, "unbind")).status, 200);
    await check(await activate("device-a", signA, card2), 403, "DEVICE_BLOCKED");
    const dashboard = await routes.bootstrap(new Request("http://127.0.0.1/api/admin/bootstrap"));
    assert.equal(dashboard.status, 200);
    const rows = (await dashboard.json()).devices;
    assert.ok(rows.some((row) => row.id === deviceA.device_id && row.block_only === 1));
    assert.ok(rows.some((row) => row.id === alias.device_id && row.risk === "blocked" && row.online === 0));
    assert.equal((await action(deviceA.device_id, "unblock")).status, 200);
    const restored = await check(await activate("device-a", signA), 200, "LICENSE_ACTIVE");
    await check(await post(routes.grant, await requestBody(signA, alias.session_id, pubA)), 403, "SESSION_REVOKED");
    await grant(await requestBody(signA, restored.session_id, pubA));
    const audit = sqlite.prepare("SELECT action FROM audit_logs WHERE project_id = ? AND action IN ('device.block', 'device.unblock') ORDER BY rowid").all(project);
    assert.deepEqual(audit.map((entry) => entry.action), ["device.block", "device.unblock"]);

    const frozen = await post(routes.action, { license_id: "license_test", action: "freeze" });
    assert.equal(frozen.status, 200);
    await check(await post(routes.grant, await requestBody(signA, restored.session_id, pubA)), 403, "SESSION_REVOKED");
    await check(await post(routes.execute, await executeBody(signA, restored.session_id)), 403, "SESSION_REVOKED");
  } finally {
    delete globalThis[Symbol.for("keypilot.winseal.test.env")];
    sqlite.close();
    await rm(work, { recursive: true, force: true });
  }
});
