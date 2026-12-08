import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { readFileSync } from "node:fs";
import { createHostControlsHost, createWindowsWorker, HOST_SETTINGS, validateHostAction } from "./host-controls.mjs";

const base = "http://127.0.0.1:4173";
function fixture(worker) {
  const handlers = new Map(), contents = new EventEmitter(), win = new EventEmitter(), opened = [], notifications = [];
  contents.mainFrame = { url: base + "/" }; contents.send = (...args) => notifications.push(args);
  win.webContents = contents; win.fullscreen = false; win.isFullScreen = () => win.fullscreen;
  win.setFullScreen = value => { win.fullscreen = value; win.emit(value ? "enter-full-screen" : "leave-full-screen"); };
  const host = createHostControlsHost({ ipcMain: { handle: (name, handler) => handlers.set(name, handler) }, window: () => win, shell: { openExternal: async uri => { opened.push(uri); } }, base, worker });
  host.attach(win);
  const event = { sender: contents, senderFrame: contents.mainFrame };
  return { host, win, contents, event, opened, notifications, invoke: (name, input, sender = event) => handlers.get("solara:" + name)(sender, input) };
}
const state = () => ({ audio: { id: "output-1", volume: 50, muted: false }, displays: [], wifi: { available: true, enabled: true, blocked: false }, bluetooth: { available: false, enabled: false, blocked: false } });

test("computer controls validate exact operations, typed values, bounds and opaque identities", () => {
  for (const request of [
    { operation: "volume", deviceId: "output-1", value: 0 }, { operation: "volume", deviceId: "output-1", value: 100 },
    { operation: "mute", deviceId: "output-1", value: true }, { operation: "brightness", displayId: "screen-1", value: 5 },
    { operation: "wifi-radio", value: false }, { operation: "bluetooth-radio", value: true },
    { operation: "wifi-list", scan: true }, { operation: "bluetooth-list" },
    { operation: "wifi-connect", networkId: "network-1", password: "<xml>& quotes ' \"", remember: false },
    { operation: "wifi-disconnect", networkId: "network-1" },
    { operation: "bluetooth-pair", deviceId: "device-1" }
  ]) assert.equal(validateHostAction(request).operation, request.operation);
  for (const request of [null, [], {}, { operation: "exec", command: "anything" }, { operation: "__proto__" },
    { operation: "wifi-radio", value: "false" }, { operation: "wifi-radio", value: 0 },
    { operation: "volume", deviceId: "output-1", value: -1 }, { operation: "volume", deviceId: "output-1", value: 101 },
    { operation: "volume", deviceId: "output-1", value: 1.2 }, { operation: "volume", deviceId: "output-1", value: NaN },
    { operation: "brightness", displayId: "screen-1", value: 0 }, { operation: "mute", deviceId: "output-1", value: false, extra: true },
    { operation: "wifi-disconnect", networkId: "bad\ncommand" }, { operation: "bluetooth-pair", deviceId: "a\nline" },
    { operation: "wifi-connect", networkId: "network-1", password: "x".repeat(65), remember: true },
    { operation: "bluetooth-list", deviceId: "unexpected" }
  ]) assert.throws(() => validateHostAction(request), /INVALID_HOST_REQUEST/);
});

test("host IPC rejects foreign contents, subframes and untrusted main-frame URLs", async () => {
  let calls = 0;
  const f = fixture({ request: async () => { calls++; return state(); }, close() {} });
  for (const event of [ { ...f.event, sender: {} }, { ...f.event, senderFrame: { url: base + "/" } } ]) {
    await assert.rejects(f.invoke("host-state", undefined, event), /INVALID_HOST_REQUEST/);
    await assert.rejects(f.invoke("host-open-settings", "network", event), /INVALID_HOST_REQUEST/);
    await assert.rejects(f.invoke("window-fullscreen", true, event), /INVALID_HOST_REQUEST/);
  }
  f.contents.mainFrame.url = "https://example.com/";
  await assert.rejects(f.invoke("host-action", { operation: "wifi-radio", value: false }), /INVALID_HOST_REQUEST/);
  assert.equal(calls, 0); assert.deepEqual(f.opened, []);
});

test("Windows settings use a fixed URI allowlist and fullscreen is isolated from WSL", async () => {
  let calls = 0;
  const f = fixture({ request: async () => { calls++; return state(); }, close() {} });
  for (const key of Object.keys(HOST_SETTINGS)) assert.equal((await f.invoke("host-open-settings", key)).ok, true);
  assert.deepEqual(f.opened, Object.values(HOST_SETTINGS));
  for (const key of ["constructor", "ms-settings:privacy-webcam", "cmd.exe", "https://example.com", null]) assert.deepEqual(await f.invoke("host-open-settings", key), { ok: false, error: "INVALID_HOST_REQUEST" });
  assert.deepEqual(await f.invoke("window-state"), { ok: true, value: { fullscreen: false } });
  assert.deepEqual(await f.invoke("window-fullscreen", true), { ok: true, value: { fullscreen: true } });
  assert.deepEqual(f.notifications.at(-1), ["solara:window-changed", { fullscreen: true }]);
  assert.equal((await f.invoke("window-fullscreen", "true")).ok, false);
  await f.invoke("window-fullscreen", false); assert.equal(f.win.fullscreen, false); assert.equal(calls, 0);
});

test("read requests share a cached state and mutations are serialized with a real refresh", async () => {
  const calls = []; let finish;
  const f = fixture({ request: async (operation, input) => { calls.push({ operation, input }); if (operation === "wifi-radio") return new Promise(resolve => { finish = resolve; }); return state(); }, close() {} });
  assert.equal((await f.invoke("host-state")).ok, true); await f.invoke("host-state"); assert.equal(calls.length, 1);
  const pending = f.invoke("host-action", { operation: "wifi-radio", value: false });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await f.invoke("host-action", { operation: "volume", deviceId: "output-1", value: 50 }), { ok: false, error: "HOST_BUSY" });
  assert.equal((await f.invoke("host-state")).value.busy, true); assert.equal(calls.length, 2);
  finish({ changed: true }); assert.equal((await pending).ok, true);
  assert.deepEqual(f.notifications.at(-1), ["solara:host-changed"]);
  await f.invoke("host-state"); assert.equal(calls.length, 3);
});

test("raw Windows errors and secret-bearing diagnostics never reach the renderer", async () => {
  const f = fixture({ request: async () => { throw new Error("private diagnostic and fake password"); }, close() {} });
  assert.deepEqual(await f.invoke("host-state"), { ok: false, error: "HOST_OPERATION_FAILED" });
  const g = fixture({ request: async () => { throw Object.assign(new Error("private"), { code: "WIFI_PERMISSION" }); }, close() {} });
  assert.deepEqual(await g.invoke("host-action", { operation: "wifi-list", scan: true }), { ok: false, error: "WIFI_PERMISSION" });
});

function fakeProcess(onRequest) {
  const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.killed = false;
  child.kill = () => { child.killed = true; };
  child.stdin = new Writable({ write(chunk, _encoding, callback) { onRequest(child, JSON.parse(chunk.toString())); callback(); } });
  return child;
}
test("the worker uses a hidden fixed executable, JSON stdin and correlated UTF-8 responses", async () => {
  let args, options, captured, child;
  const worker = createWindowsWorker({ platform: "win32", spawnProcess: (executable, argv, opts) => {
    assert.match(executable, /WindowsPowerShell[\\/]v1\.0[\\/]powershell\.exe$/);
    args = argv; options = opts;
    return child = fakeProcess((process, request) => {
      captured = request;
      const response = Buffer.from(JSON.stringify({ id: request.id, ok: true, result: { name: "测试设备" } }) + "\n");
      queueMicrotask(() => { process.stdout.write(response.subarray(0, response.length - 5)); process.stdout.write(response.subarray(response.length - 5)); });
    });
  } });
  try {
    assert.deepEqual(await worker.request("wifi-connect", { password: "fake-test-password" }), { name: "测试设备" });
    assert.equal(args.includes("fake-test-password"), false); assert.equal(options.windowsHide, true); assert.equal(options.shell, false);
    assert.equal(captured.input.password, "fake-test-password");
  } finally { worker.close(); }
  assert.equal(child.killed, true);
});

test("bad worker output and timeouts fail closed without exposing raw data", async () => {
  const broken = createWindowsWorker({ platform: "win32", spawnProcess: () => fakeProcess(child => queueMicrotask(() => child.stdout.write("private diagnostic\n"))) });
  try { await assert.rejects(broken.request("state"), /^Error: HOST_OPERATION_FAILED$/); } finally { broken.close(); }
  let process;
  const slow = createWindowsWorker({ platform: "win32", timeoutMs: 10, spawnProcess: () => process = fakeProcess(() => {}) });
  try { await assert.rejects(slow.request("state"), /^Error: HOST_TIMEOUT$/); assert.equal(process.killed, true); } finally { slow.close(); }
  const unsupported = createWindowsWorker({ platform: "linux" });
  await assert.rejects(unsupported.request("state"), /HOST_UNAVAILABLE/); unsupported.close();
});

test("the worker stops when idle but never leaves a request pending on close", async () => {
  let process;
  const worker = createWindowsWorker({ platform: "win32", idleMs: 10, spawnProcess: () => process = fakeProcess((child, request) => queueMicrotask(() => child.stdout.write(JSON.stringify({ id: request.id, ok: true, result: {} }) + "\n"))) });
  await worker.request("state"); await new Promise(resolve => setTimeout(resolve, 25)); assert.equal(process.killed, true); worker.close();
  const pending = createWindowsWorker({ platform: "win32", spawnProcess: () => fakeProcess(() => {}) });
  const request = pending.request("state"); pending.close(); await assert.rejects(request, /HOST_UNAVAILABLE/);
});

test("packaging includes the worker and native interfaces; Wi-Fi profiles use an XML writer", () => {
  const packager = readFileSync(new URL("./package.mjs", import.meta.url), "utf8");
  for (const name of ["host-controls.mjs", "host-worker.ps1", "host-native.cs"]) assert.ok(packager.includes(`"${name}"`));
  const native = readFileSync(new URL("./host-native.cs", import.meta.url), "utf8");
  assert.match(native, /XmlWriter\.Create/); assert.match(native, /WlanSetProfile\(client\.handle, ref guid, 2, xml, null, false/);
  assert.doesNotMatch(native, /WriteAllText|Process\.Start|SetSystemRadioState|Registry\./);
});

test("real Windows host reads and a no-op volume write preserve device state", { skip: process.platform !== "win32" || process.env.SOLARA_HOST_INTEGRATION !== "1" }, async () => {
  const worker = createWindowsWorker();
  try {
    const before = await worker.request("state");
    assert.ok(Array.isArray(before.displays)); assert.equal(typeof before.wifi.enabled, "boolean");
    if (before.audio) {
      await worker.request("volume", { deviceId: before.audio.id, value: before.audio.volume });
      const after = await worker.request("state");
      assert.equal(after.audio.id, before.audio.id); assert.equal(after.audio.volume, before.audio.volume); assert.equal(after.audio.muted, before.audio.muted);
    }
    await assert.rejects(worker.request("brightness", { displayId: "stale-owned-test-id", value: 50 }), /DISPLAY_CHANGED/);
  } finally { worker.close(); }
});
