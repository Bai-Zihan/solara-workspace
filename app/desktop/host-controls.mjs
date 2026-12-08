import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isInternalUrl } from "./policy.mjs";

const directory = path.dirname(fileURLToPath(import.meta.url));
export const HOST_SETTINGS = Object.freeze({
  network: "ms-settings:network-wifi", sound: "ms-settings:sound", display: "ms-settings:display",
  bluetooth: "ms-settings:bluetooth", airplane: "ms-settings:network-airplanemode", power: "ms-settings:powersleep",
  location: "ms-settings:privacy-location"
});
const codes = new Set([
  "HOST_UNAVAILABLE", "HOST_TIMEOUT", "HOST_BUSY", "HOST_OPERATION_FAILED", "INVALID_HOST_REQUEST",
  "AUDIO_DEVICE_CHANGED", "DISPLAY_CHANGED", "BRIGHTNESS_FAILED", "RADIO_UNAVAILABLE", "RADIO_PERMISSION",
  "RADIO_HARDWARE_OFF", "RADIO_STATE_NOT_CHANGED", "WIFI_PERMISSION", "WIFI_SERVICE_UNAVAILABLE", "WIFI_FAILED",
  "WIFI_UNAVAILABLE", "WIFI_NETWORK_CHANGED", "WIFI_WINDOWS_REQUIRED", "WIFI_PASSWORD_INVALID", "WIFI_CONNECT_FAILED",
  "BLUETOOTH_DEVICE_CHANGED", "BLUETOOTH_PAIR_FAILED"
]);
const failure = code => Object.assign(new Error(codes.has(code) ? code : "HOST_OPERATION_FAILED"), { code: codes.has(code) ? code : "HOST_OPERATION_FAILED" });

export function validateHostAction(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw failure("INVALID_HOST_REQUEST");
  const schemas = {
    volume: { deviceId: "id", value: "volume" }, mute: { deviceId: "id", value: "boolean" },
    brightness: { displayId: "id", value: "brightness" }, "wifi-radio": { value: "boolean" },
    "bluetooth-radio": { value: "boolean" }, "wifi-list": { scan: "boolean" },
    "wifi-connect": { networkId: "id", password: "password", remember: "boolean" },
    "wifi-disconnect": { networkId: "id" }, "bluetooth-list": {}, "bluetooth-pair": { deviceId: "id" }
  };
  if (typeof value.operation !== "string" || !Object.hasOwn(schemas, value.operation)) throw failure("INVALID_HOST_REQUEST");
  const schema = schemas[value.operation], input = {};
  if (Object.keys(value).length !== Object.keys(schema).length + 1) throw failure("INVALID_HOST_REQUEST");
  for (const [key, type] of Object.entries(schema)) {
    const item = value[key];
    const valid = type === "boolean" ? typeof item === "boolean"
      : type === "id" ? typeof item === "string" && item.length > 0 && item.length <= 2048 && !/[\x00-\x1f]/.test(item)
      : type === "password" ? typeof item === "string" && item.length <= 64 && !/[\x00-\x1f]/.test(item)
      : Number.isInteger(item) && item >= (type === "brightness" ? 5 : 0) && item <= 100;
    if (!valid) throw failure("INVALID_HOST_REQUEST");
    input[key] = item;
  }
  return { operation: value.operation, input };
}

export function createWindowsWorker({ spawnProcess = spawn, platform = process.platform, timeoutMs = 25000, idleMs = 30000 } = {}) {
  let child, sequence = 0, idle, disposed = false;
  const pending = new Map();
  function stop(code = "HOST_UNAVAILABLE") {
    clearTimeout(idle);
    const previous = child; child = undefined;
    for (const request of pending.values()) { clearTimeout(request.timer); request.reject(failure(code)); }
    pending.clear();
    previous?.stdin?.end();
    previous?.kill();
  }
  function armIdle() {
    clearTimeout(idle);
    if (!pending.size && child) { idle = setTimeout(() => stop(), idleMs); idle.unref?.(); }
  }
  function start() {
    if (disposed || platform !== "win32") throw failure("HOST_UNAVAILABLE");
    if (child) return;
    const executable = path.win32.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const current = spawnProcess(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", path.join(directory, "host-worker.ps1")], {
      cwd: directory, windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"]
    });
    child = current;
    let buffer = "";
    current.stdout.setEncoding("utf8");
    current.stdout.on("data", value => {
      if (child !== current) return;
      buffer += value;
      if (buffer.length > 1024 * 1024) { stop("HOST_OPERATION_FAILED"); return; }
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).replace(/^\uFEFF/, "").trim(); buffer = buffer.slice(newline + 1);
        if (!line) continue;
        let result;
        try { result = JSON.parse(line); } catch { stop("HOST_OPERATION_FAILED"); return; }
        const request = pending.get(result.id);
        if (!request || typeof result.ok !== "boolean") { stop("HOST_OPERATION_FAILED"); return; }
        pending.delete(result.id); clearTimeout(request.timer);
        result.ok ? request.resolve(result.result) : request.reject(failure(result.error));
        armIdle();
      }
    });
    current.stderr.on("data", () => {});
    current.on("error", () => { if (child === current) stop(); });
    current.on("exit", () => { if (child === current) stop(); });
    current.stdin.on("error", () => { if (child === current) stop(); });
  }
  return {
    request(operation, input = {}) {
      try { start(); } catch (error) { return Promise.reject(error); }
      if (pending.size >= 8) return Promise.reject(failure("HOST_BUSY"));
      clearTimeout(idle);
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => stop("HOST_TIMEOUT"), operation === "bluetooth-pair" ? 60000 : timeoutMs);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(JSON.stringify({ id, operation, input }) + "\n", error => { if (error && pending.has(id)) stop(); });
      });
    },
    close() { disposed = true; stop(); }
  };
}

export function createHostControlsHost({ ipcMain, window, shell, base, worker = createWindowsWorker() }) {
  let cached, cachedAt = 0, reading, busy = false;
  const validate = event => {
    const contents = window()?.webContents;
    if (!contents || event.sender !== contents || event.senderFrame !== contents.mainFrame || !isInternalUrl(event.senderFrame.url, base)) throw failure("INVALID_HOST_REQUEST");
  };
  const wrap = action => async (event, input) => {
    validate(event);
    try { return { ok: true, value: await action(input) }; }
    catch (error) { return { ok: false, error: codes.has(error?.code) ? error.code : "HOST_OPERATION_FAILED" }; }
  };
  async function readState(force = false) {
    if (busy) { if (cached) return { ...cached, busy: true }; throw failure("HOST_BUSY"); }
    if (!force && cached && Date.now() - cachedAt < 1500) return { ...cached, busy: false };
    if (!reading) reading = worker.request("state").then(value => { cached = value; cachedAt = Date.now(); return { ...value, busy: false }; }).finally(() => { reading = undefined; });
    return reading;
  }
  ipcMain.handle("solara:host-state", wrap(() => readState()));
  ipcMain.handle("solara:host-action", wrap(async input => {
    const action = validateHostAction(input);
    if (busy) throw failure("HOST_BUSY");
    busy = true;
    try {
      await reading;
      return await worker.request(action.operation, action.input);
    } finally {
      busy = false; cachedAt = 0;
      window()?.webContents.send("solara:host-changed");
    }
  }));
  ipcMain.handle("solara:host-open-settings", wrap(async target => {
    if (typeof target !== "string" || !Object.hasOwn(HOST_SETTINGS, target)) throw failure("INVALID_HOST_REQUEST");
    await shell.openExternal(HOST_SETTINGS[target]); return true;
  }));
  ipcMain.handle("solara:window-state", wrap(() => ({ fullscreen: window().isFullScreen() })));
  ipcMain.handle("solara:window-fullscreen", wrap(async value => {
    if (typeof value !== "boolean") throw failure("INVALID_HOST_REQUEST");
    window().setFullScreen(value);
    return { fullscreen: window().isFullScreen() };
  }));
  return {
    attach(target) {
      const notify = () => target.webContents.send("solara:window-changed", { fullscreen: target.isFullScreen() });
      target.on("enter-full-screen", notify); target.on("leave-full-screen", notify);
    },
    close() { worker.close(); }
  };
}
