import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter, once } from "node:events";
import { PassThrough } from "node:stream";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import WebSocket from "ws";
import { EmbeddedApps, EmbeddedSession, attachEmbeddedDisplays, createEmbeddedAppsRouter, validateApplicationUrl, validateEmbeddedRequest } from "./embedded-apps.mjs";

function fixture({ graphicsReady = true, installed = true, canInstall = true } = {}) {
  let sequence = 0;
  const calls = [], state = { graphicsReady, firefox: installed ? "/usr/bin/firefox" : null, vscode: installed ? "/usr/share/code/code" : null, canInstall,
    graphicsPackages: ["tigervnc-standalone-server", "tigervnc-tools", "openbox"] };
  const manager = new EmbeddedApps({ linux: async (distro, action, options, settings) => {
    calls.push({ distro, action, options, settings });
    if (action === "status") return { ...state };
    if (action === "install-embedded") { state.graphicsReady = true; state[options.id] = "installed"; return { installed: true }; }
    throw new Error("Unexpected operation");
  }, makeSession: (distro, app, path) => {
    const session = { id: sequence++ ? randomUUID() : "48b4ec0a-3d74-4d43-a8b2-6b252f487e60", token: "a".repeat(48), password: "ab12cd34", socket: "/tmp/solara-display-test/display.sock",
      distro, app, path, directory: path ? !path.endsWith(".txt") : true, state: "running", viewers: new Set(),
      publicView() { return { id: this.id, distro, app, token: this.token, password: this.password, state: this.state, activation: this.activation || 0 }; },
      async command(action, options) { calls.push({ action, options, distro, app }); return action === "open" ? { path: options.path, directory: false } : { requested: true }; },
      dispose() { this.state = "closed"; }
    }; session.ready = Promise.resolve(session); return session;
  } });
  return { manager, calls, state };
}

test("Solara always starts an embedded Linux app without touching Windows VS Code", async () => {
  const { manager, calls } = fixture();
  const result = await manager.launch("Ubuntu", { id: "vscode", path: "/home/demo/a project.txt" });
  assert.equal(result.provider, "linux-embedded"); assert.equal(result.session.app, "vscode");
  assert.equal(result.filePath, "/home/demo/a project.txt");
  assert.equal(calls.some(call => call.action === "install-embedded"), false);
  assert.equal(JSON.stringify(result).includes("/tmp/"), false);
});

test("existing sessions are reused, and new file arguments retain their exact boundaries", async () => {
  const { manager, calls } = fixture();
  const first = await manager.launch("Ubuntu", { id: "vscode" });
  const path = "/home/demo/中文 project;$(not a command).txt";
  const second = await manager.launch("Ubuntu", { id: "vscode", path });
  assert.equal(first.session.id, second.session.id); assert.equal(manager.sessions.size, 1);
  assert.deepEqual(calls.find(call => call.action === "open").options, { path });
});

test("first use lists missing apps and graphics packages but never silently installs them", async () => {
  const { manager, calls } = fixture({ graphicsReady: false, installed: false });
  const result = await manager.launch("Ubuntu", { id: "firefox" });
  assert.equal(result.launched, false); assert.equal(result.plan.provider, "linux-embedded");
  assert.deepEqual(result.plan.packages, ["tigervnc-standalone-server", "tigervnc-tools", "openbox", "firefox"]);
  assert.equal(calls.some(call => call.action === "install-embedded"), false);
  await manager.install("Ubuntu", { id: "firefox", token: result.plan.token, confirmed: true });
  assert.deepEqual(calls.find(call => call.action === "install-embedded").settings, { linuxUser: "root", timeoutMs: 0 });
  assert.equal((await manager.launch("Ubuntu", { id: "firefox" })).session.app, "firefox");
});

test("only the editor offers missing secure keyring dependencies, without silently installing or blocking Firefox", async () => {
  const f = fixture(); f.state.keyringReady = false; f.state.keyringPackages = ["gnome-keyring", "libsecret-1-0", "libglib2.0-bin"];
  const result = await f.manager.launch("Ubuntu", { id: "vscode" });
  assert.equal(result.launched, false); assert.deepEqual(result.plan.packages, f.state.keyringPackages);
  assert.equal(f.calls.some(call => call.action === "install-embedded"), false);
  assert.equal((await f.manager.launch("Ubuntu", { id: "firefox" })).launched, true);
});

test("installation approval is explicit, fresh, one-use, and bound to the exact package plan", async () => {
  const f = fixture({ graphicsReady: false, installed: false });
  const { plan } = await f.manager.launch("Ubuntu", { id: "vscode" });
  for (const input of [{ id: "vscode", token: plan.token, confirmed: false }, { id: "firefox", token: plan.token, confirmed: true }]) await assert.rejects(f.manager.install("Ubuntu", input), /fresh confirmation/);
  await assert.rejects(f.manager.install("Debian", { id: "vscode", token: plan.token, confirmed: true }), /fresh confirmation/);
  f.state.graphicsReady = true;
  await assert.rejects(f.manager.install("Ubuntu", { id: "vscode", token: plan.token, confirmed: true }), /availability changed/);
  await assert.rejects(f.manager.install("Ubuntu", { id: "vscode", token: plan.token, confirmed: true }), /fresh confirmation/);
  assert.equal(f.calls.some(call => call.action === "install-embedded"), false);
});

test("embedded request validation refuses arbitrary apps, commands, credentials and control characters", () => {
  for (const input of [null, [], { id: "cmd.exe" }, { id: "vscode", command: "anything" }, { id: "vscode", path: "a\0b" }, { id: "firefox", password: "anything" }, { id: "firefox", url: "https://example.com" }, { id: "firefox", proxyPort: 7897 }, { id: "vscode", profileHome: "/tmp/profile" }]) assert.throws(() => validateEmbeddedRequest(input));
  validateEmbeddedRequest({ id: "vscode", path: "/home/demo/my project.txt" });
});

test("private application links accept only safe HTTP(S) and Code callback URLs", () => {
  for (const url of ["https://github.com/login?test=1", "http://localhost:43129/callback?code=test", "vscode://vscode.github-authentication/did-authenticate?state=test"])
    assert.equal(validateApplicationUrl(url), url);
  for (const url of [null, "javascript:alert(1)", "file:///etc/passwd", "https://user:secret@example.com/", "https://example.com/a\nb", "https://example.com/a b", "vscode:/no-host", "https://example.com/" + "x".repeat(8192)]) assert.throws(() => validateApplicationUrl(url));
});

test("Code links open in same-distribution Firefox and callbacks return to the original Code session without exposing URLs in descriptors", async () => {
  const f = fixture();
  const code = (await f.manager.launch("Ubuntu", { id: "vscode" })).session;
  const other = (await f.manager.launch("Debian", { id: "firefox" })).session;
  const web = "https://github.com/login/oauth/authorize?state=private-test-state";
  await f.manager.get(code.id, "Ubuntu").onBrowserUrl(web);
  const firefox = f.manager.list("Ubuntu").find(session => session.app === "firefox");
  assert.notEqual(firefox.id, other.id); assert.equal(firefox.activation, 1);
  assert.deepEqual(f.calls.find(call => call.action === "browse"), { distro: "Ubuntu", app: "firefox", action: "browse", options: { url: web } });
  const callback = "vscode://vscode.github-authentication/did-authenticate?state=private-test-state";
  await f.manager.get(firefox.id, "Ubuntu").onBrowserUrl(callback);
  assert.equal(f.calls.at(-1).app, "vscode"); assert.equal(f.calls.at(-1).options.url, callback);
  assert.equal(f.manager.get(code.id, "Ubuntu").activation, 2); assert.equal(f.manager.list("Ubuntu").length, 2);
  assert.doesNotMatch(JSON.stringify(f.manager.list("Ubuntu")), /private-test-state|oauth|did-authenticate/);
});

test("web links never silently install a missing browser, and unsafe or excess links never reach an application", async () => {
  const f = fixture(); const code = await f.manager.launch("Ubuntu", { id: "vscode" });
  const source = f.manager.get(code.session.id, "Ubuntu"); f.state.firefox = null;
  await source.onBrowserUrl("https://github.com/"); assert.equal(source.linkError, "firefox-required");
  assert.equal(f.calls.some(call => call.action === "install-embedded" || call.action === "browse"), false);
  await assert.rejects(source.onBrowserUrl("file:///etc/passwd"));
  f.manager.routing = 8; await assert.rejects(source.onBrowserUrl("https://github.com/"));
  assert.equal(f.calls.some(call => call.action === "browse"), false);
});

test("pending asynchronous session creation reserves the limit and disposes helpers when the manager shuts down", async () => {
  const f = fixture(), original = f.manager.makeSession, releases = [];
  f.manager.makeSession = (...args) => new Promise(resolve => releases.push(() => resolve(original(...args))));
  const pending = Array.from({ length: 8 }, (_, index) => f.manager.launch("Distro" + index, { id: "firefox" }).then(value => ({ value }), error => ({ error })));
  await new Promise(resolve => setImmediate(resolve)); assert.equal(f.manager.starting, 8);
  await assert.rejects(f.manager.launch("NinthDistro", { id: "firefox" }), /Close an application session/);
  f.manager.dispose(); releases.forEach(release => release());
  const results = await Promise.all(pending); assert.ok(results.every(result => result.error));
  assert.equal(f.manager.starting, 0); assert.equal(f.manager.sessions.size, 0);
});

test("session proxy lifetime follows the application and link failures expose only fixed errors", async () => {
  const child = new EventEmitter(); child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  const proxy = { port: 41234, dispose() { this.closed = true; } };
  const session = new EmbeddedSession("Ubuntu", "vscode", undefined, { proxy, spawn: (_, __, options) => {
    assert.equal(options.proxyPort, proxy.port); assert.match(options.browserSource, /SOLARA_BROWSER_SOCKET/); return child;
  } });
  child.stdout.write(JSON.stringify({ event: "ready", socket: "/tmp/solara-display-test/display.sock", password: "ab12cd34" }) + "\n"); await session.ready;
  session.onBrowserUrl = async () => { throw new Error("private OAuth URL"); };
  child.stdout.write(JSON.stringify({ event: "open-url", url: "https://github.com/login" }) + "\n");
  await new Promise(resolve => setImmediate(resolve)); assert.equal(session.linkError, "open-failed");
  assert.equal(session.publicView().network, "windows-proxy"); assert.doesNotMatch(JSON.stringify(session.publicView()), /private OAuth URL|github\.com/);
  session.dispose(); assert.equal(proxy.closed, true); assert.equal(session.state, "closed");
});

test("keyring startup failures are helpful but arbitrary helper error details remain private", async () => {
  const safe = "Secure application sign-in storage could not be unlocked. Your existing data was not replaced.";
  for (const message of [safe, "private credential material"]) {
    const child = new EventEmitter(); child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    const session = new EmbeddedSession("Ubuntu", "vscode", undefined, { spawn: () => child });
    const rejected = assert.rejects(session.ready, error => error.message === (message === safe ? safe : "The application could not start inside Solara."));
    child.stdout.write(JSON.stringify({ event: "error", error: message }) + "\n");
    await rejected; await session.dispose();
  }
});

test("session controls are fixed operations, distribution-bound, and never cached", async () => {
  const f = fixture(); const result = await f.manager.launch("Ubuntu", { id: "vscode" });
  const responses = [], headers = new Map();
  const route = createEmbeddedAppsRouter({ manager: f.manager, getDistro: async value => value,
    readBody: async req => JSON.stringify(req.body), json: (_, status, value) => responses.push({ status, value }) });
  const response = { setHeader: (key, value) => headers.set(key, value) };
  const url = new URL(`http://127.0.0.1/api/desktop-apps/sessions/${result.session.id}/activate`);
  await route({ method: "POST", body: { distro: "Ubuntu" } }, response, url);
  assert.equal(responses.at(-1).status, 200); assert.equal(f.calls.at(-1).action, "activate");
  assert.equal(headers.get("Cache-Control"), "no-store");
  await route({ method: "POST", body: { distro: "Debian" } }, response, url);
  assert.equal(responses.at(-1).status, 400);
  await route({ method: "POST", body: { distro: "Ubuntu", command: "unapproved" } }, response, url);
  assert.equal(responses.at(-1).status, 400);
});

test("display streaming requires the current session capability and an approved local origin", async t => {
  const f = fixture(); await f.manager.launch("Ubuntu", { id: "firefox" });
  const server = createServer(); server.listen(0, "127.0.0.1"); await once(server, "listening"); const port = server.address().port;
  let spawned = 0;
  const wss = await attachEmbeddedDisplays(server, f.manager, port, { spawn: (_, action, options) => {
    assert.equal(action, "connect"); assert.equal(options.socket, "/tmp/solara-display-test/display.sock"); spawned++;
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough();
    child.stdin.on("data", data => child.stdout.write(data)); return child;
  } });
  t.after(async () => { for (const client of wss.clients) client.terminate(); wss.close(); await new Promise(resolve => server.close(resolve)); });
  const url = `ws://127.0.0.1:${port}/api/desktop-apps/sessions/48b4ec0a-3d74-4d43-a8b2-6b252f487e60/display?token=${"a".repeat(48)}`;
  for (const [candidate, origin] of [[url, "https://evil.invalid"], [url.replace(/a{48}$/, "b".repeat(48)), `http://127.0.0.1:${port}`]]) {
    await new Promise(resolve => { const client = new WebSocket(candidate, { origin }); client.once("unexpected-response", (_, response) => { assert.equal(response.statusCode, 403); response.resume(); client.terminate(); }); client.on("error", () => {}); client.once("close", resolve); });
  }
  assert.equal(spawned, 0);
  const client = new WebSocket(url, { origin: `http://127.0.0.1:${port}` }); await once(client, "open");
  const reply = once(client, "message"); client.send(Buffer.from("RFB test")); assert.equal((await reply)[0].toString(), "RFB test");
  assert.equal(spawned, 1); client.close(); await once(client, "close");
});
