import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { callLinuxHelper, spawnLinuxHelper } from "./runtime.mjs";
import { ApplicationProxy, readWindowsApplicationProxy } from "./application-proxy.mjs";

const linuxSource = readFileSync(new URL("./linux_apps.py", import.meta.url), "utf8");
const sessionSource = readFileSync(new URL("./embedded_apps.py", import.meta.url), "utf8");
const socketSource = readFileSync(new URL("./embedded_socket.py", import.meta.url), "utf8");
const browserSource = readFileSync(new URL("./embedded_browser.py", import.meta.url), "utf8");
const failure = "The application could not start inside Solara.";
const safeStartupErrors = new Set([
  "Secure application sign-in storage is unavailable. Your existing data was not replaced.",
  "Secure application sign-in storage could not be unlocked. Your existing data was not replaced.",
  "This Linux editor profile is already in use by another Solara session."
]);
const apps = new Set(["firefox", "vscode"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function validateApplicationUrl(value) {
  if (typeof value !== "string" || value.length > 8192 || /[\x00-\x20]/.test(value)) throw new Error("Invalid application URL.");
  const url = new URL(value);
  if (!["http:", "https:", "vscode:"].includes(url.protocol) || !url.hostname || url.username || url.password || url.href.length > 8192) throw new Error("Invalid application URL.");
  return url.href;
}

export function validateEmbeddedRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || !apps.has(input.id)
    || Object.keys(input).some(key => !["id", "distro", "path", "token", "confirmed"].includes(key))) throw new Error("Invalid desktop application request.");
  if (input.path !== undefined && (typeof input.path !== "string" || !input.path || input.path.length > 4096 || /[\x00-\x1f]/.test(input.path))) throw new Error("Choose a valid Linux file or folder.");
}

export class EmbeddedSession {
  constructor(distro, app, path, { spawn = spawnLinuxHelper, proxy = null, profileHome, keyringPassword = null } = {}) {
    if (keyringPassword !== null && (app !== "vscode" || typeof keyringPassword !== "string" || !/^[a-f0-9]{64}$/.test(keyringPassword))) throw new Error("Invalid private application credential storage.");
    this.id = randomUUID(); this.token = randomBytes(24).toString("hex"); this.distro = distro; this.app = app;
    this.keyringEnabled = Boolean(keyringPassword);
    this.spawn = spawn; this.proxy = proxy; this.state = "starting"; this.pending = new Map(); this.viewers = new Set();
    this.ready = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
    this.child = spawn(distro, "session", { id: app, browserSource, ...(keyringPassword ? { keyringPassword } : {}), ...(proxy ? { proxyPort: proxy.port } : {}), ...(profileHome ? { profileHome } : {}), ...(path ? { path } : {}) }, sessionSource);
    this.child.stdin.on("error", () => this.exited(failure));
    this.child.stderr.on("data", () => {});
    let buffer = "";
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", data => {
      buffer += data;
      while (buffer.includes("\n")) {
        const end = buffer.indexOf("\n"), line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        if (line.length > 64 * 1024) { this.dispose(); return; }
        try { this.receive(JSON.parse(line)); } catch { this.dispose(); return; }
      }
      if (buffer.length > 64 * 1024) this.dispose();
    });
    this.child.once("error", () => this.exited(failure));
    this.child.once("exit", () => this.exited(this.state === "starting" ? failure : undefined));
    this.timer = setTimeout(() => { this.exited("The private Linux application display could not start."); this.child.stdin.end(); }, 25_000);
  }
  receive(message) {
    if (message.event === "ready") {
      if (this.state !== "starting" || !/^\/tmp\/solara-display-[\w-]+\/display\.sock$/.test(message.socket || "") || !/^[a-f0-9]{8}$/.test(message.password || "")) throw new Error(failure);
      if (this.keyringEnabled && message.keyring !== true) throw new Error(failure);
      this.socket = message.socket; this.password = message.password; this.path = message.path; this.directory = message.directory;
      this.state = "running"; clearTimeout(this.timer); this.resolve(this);
    } else if (message.event === "open-url") {
      try { Promise.resolve(this.onBrowserUrl?.(validateApplicationUrl(message.url))).catch(() => { this.linkError ||= "open-failed"; }); }
      catch { this.linkError = "open-failed"; }
    } else if (message.event === "error") this.exited(safeStartupErrors.has(message.error) ? message.error : failure);
    else if (message.event === "exited") this.exited();
    else if (this.pending.has(message.request)) {
      const request = this.pending.get(message.request); this.pending.delete(message.request); clearTimeout(request.timer);
      if (message.error) request.reject(new Error("The application session operation failed.")); else request.resolve(message.result);
    }
  }
  publicView() {
    return { id: this.id, app: this.app, distro: this.distro, state: this.state, token: this.token,
      password: this.password, activation: this.activation || 0, network: this.proxy ? "windows-proxy" : "linux", ...(this.app === "vscode" ? { credentialStore: this.keyringEnabled ? "encrypted" : "unavailable" } : {}), ...(this.path ? { path: this.path } : {}) };
  }
  command(action, options = {}) {
    if (this.state !== "running") return Promise.reject(new Error("This application session is no longer running."));
    const request = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(request); reject(new Error("The application session operation failed.")); }, 15_000);
      this.pending.set(request, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ action, ...options, request }) + "\n");
    });
  }
  exited(error) {
    if (this.state === "closed") return;
    this.state = "closed"; clearTimeout(this.timer);
    this.proxy?.dispose();
    this.reject(new Error(error || "This application session is no longer running."));
    for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(new Error("This application session is no longer running.")); }
    this.pending.clear();
    for (const viewer of this.viewers) viewer.close();
  }
  dispose() {
    if (this.disposing) return this.disposing;
    this.child.stdin.end(); this.exited();
    this.disposing = this.child.exitCode === null ? new Promise(resolve => {
      const timer = setTimeout(() => { this.child.kill(); resolve(); }, 9000);
      this.child.once("exit", () => { clearTimeout(timer); resolve(); });
    }) : Promise.resolve();
    return this.disposing;
  }
}

export class EmbeddedApps {
  constructor({ linux = (distro, action, options = {}, settings = {}) => callLinuxHelper(distro, action, options, linuxSource, settings),
    makeSession, readProxy = readWindowsApplicationProxy, keyringPassword = async () => null, now = Date.now } = {}) {
    makeSession ||= async (distro, app, path) => {
      const password = app === "vscode" ? await keyringPassword(distro) : null;
      const configuration = await readProxy();
      const proxy = configuration ? new ApplicationProxy(distro, configuration) : null;
      if (proxy) await proxy.ready;
      try { return new EmbeddedSession(distro, app, path, { proxy, keyringPassword: password }); }
      catch (error) { proxy?.dispose(); throw error; }
    };
    Object.assign(this, { linux, makeSession, now }); this.sessions = new Map(); this.plans = new Map(); this.installing = new Set(); this.opening = new Map();
    this.starting = 0; this.activation = 0; this.routing = 0; this.disposed = false;
  }
  async state(distro) {
    const state = await this.linux(distro, "status");
    return { distro, graphicsReady: state.graphicsReady, apps: [...apps].map(id => ({ id, installed: Boolean(state[id]), provider: "linux-embedded", canInstall: state.canInstall })) };
  }
  packages(state, id) { return [...(state.graphicsReady ? [] : state.graphicsPackages || []), ...(id === "vscode" && state.keyringReady === false ? state.keyringPackages || [] : []), ...(!state[id] ? [id === "vscode" ? "code" : "firefox"] : [])]; }
  async launch(distro, input) {
    validateEmbeddedRequest(input);
    if (this.disposed) throw new Error("This application session is no longer running.");
    const key = distro + ":" + input.id;
    if (this.opening.has(key)) { await this.opening.get(key); return this.launch(distro, input); }
    const active = [...this.sessions.values()].find(session => session.distro === distro && session.app === input.id && session.state === "running");
    if (active) {
      const target = input.id === "vscode" && input.path ? await active.command("open", { path: input.path }) : null;
      return { launched: true, provider: "linux-embedded", session: active.publicView(), ...(target && !target.directory ? { filePath: target.path } : {}) };
    }
    const opening = this.start(distro, input); this.opening.set(key, opening);
    try { return await opening; } finally { this.opening.delete(key); }
  }
  async start(distro, input) {
    const state = await this.linux(distro, "status");
    const packages = this.packages(state, input.id);
    if (packages.length) {
      if (!state.canInstall) throw new Error("Automatic application installation currently supports Ubuntu and Debian with APT.");
      for (const [key, plan] of this.plans) if (plan.expires <= this.now()) this.plans.delete(key);
      if (this.plans.size >= 40) throw new Error("Too many application setup requests. Close an older request and retry.");
      const token = randomUUID(); this.plans.set(token, { distro, id: input.id, packages, expires: this.now() + 600_000 });
      return { launched: false, plan: { token, id: input.id, distro, provider: "linux-embedded", packages } };
    }
    for (const [id, session] of this.sessions) if (session.state === "closed") this.sessions.delete(id);
    if (this.sessions.size + this.starting >= 8) throw new Error("Close an application session before opening another.");
    let session;
    this.starting++;
    try { session = await this.makeSession(distro, input.id, input.path); }
    finally { this.starting--; }
    if (this.disposed) { session.dispose(); throw new Error("This application session is no longer running."); }
    this.sessions.set(session.id, session);
    session.onBrowserUrl = async value => {
      if (this.routing >= 8) throw new Error("The application session operation failed.");
      this.routing++;
      try {
        const url = validateApplicationUrl(value), id = new URL(url).protocol === "vscode:" ? "vscode" : "firefox";
        const result = await this.launch(distro, { id });
        if (!result.launched) { session.linkError = "firefox-required"; return; }
        const target = this.get(result.session.id, distro);
        await target.command("browse", { url }); target.activation = ++this.activation; session.linkError = null;
      } finally { this.routing--; }
    };
    try { await session.ready; }
    catch (error) { session.dispose(); this.sessions.delete(session.id); throw error; }
    return { launched: true, provider: "linux-embedded", session: session.publicView(), ...(session.path && session.directory === false ? { filePath: session.path } : {}) };
  }
  async install(distro, input) {
    validateEmbeddedRequest(input);
    const plan = this.plans.get(input.token);
    if (input.confirmed !== true || !plan || plan.expires <= this.now() || plan.distro !== distro || plan.id !== input.id) throw new Error("Application installation requires a fresh confirmation.");
    this.plans.delete(input.token);
    if (this.installing.has(distro)) throw new Error("This application is already being installed. Wait for it to finish.");
    this.installing.add(distro);
    try {
      const current = await this.linux(distro, "status");
      if (JSON.stringify(this.packages(current, input.id)) !== JSON.stringify(plan.packages)) throw new Error("Application availability changed. Close this dialog and open the application again.");
      await this.linux(distro, "install-embedded", { id: input.id, confirmed: true }, { linuxUser: "root", timeoutMs: 0 });
      return { installed: true, provider: "linux-embedded" };
    } finally { this.installing.delete(distro); }
  }
  list(distro) { return [...this.sessions.values()].filter(session => session.distro === distro && session.state === "running").map(session => session.publicView()); }
  get(id, distro) {
    const session = uuid.test(id) && this.sessions.get(id);
    if (!session || session.distro !== distro) throw new Error("This application session is no longer running.");
    return session;
  }
  dispose() { this.disposed = true; return Promise.allSettled([...this.sessions.values()].map(session => session.dispose())); }
}

export function createEmbeddedAppsRouter({ manager = new EmbeddedApps(), getDistro, readBody, json }) {
  const route = async (req, res, url) => {
    if (!/^\/api\/desktop-apps(?:\/|$)/.test(url.pathname)) return false;
    res.setHeader("Cache-Control", "no-store");
    try {
      const body = req.method === "POST" ? JSON.parse(await readBody(req) || "{}") : {};
      const distro = await getDistro(body.distro || url.searchParams.get("distro"));
      const match = /^\/api\/desktop-apps\/sessions\/([^/]+)(\/(?:close|activate|windows))?$/.exec(url.pathname);
      if (req.method === "GET" && url.pathname === "/api/desktop-apps/sessions") json(res, 200, { sessions: manager.list(distro) });
      else if (match && req.method === "GET" && !match[2]) {
        const session = manager.get(match[1], distro); json(res, 200, { id: session.id, state: session.state, linkError: session.linkError || null, networkError: Boolean(session.proxy?.closed) });
      } else if (match && req.method === "GET" && match[2] === "/windows") json(res, 200, await manager.get(match[1], distro).command("windows"));
      else if (match && req.method === "POST" && ["/close", "/activate"].includes(match[2])
        && Object.keys(body).every(key => key === "distro" || match[2] === "/activate" && key === "window")
        && (body.window === undefined || typeof body.window === "string" && /^0x[0-9a-fA-F]{1,16}$/.test(body.window))) json(res, 200, await manager.get(match[1], distro).command(match[2].slice(1), body.window ? { window: body.window } : {}));
      else if (req.method === "GET" && url.pathname === "/api/desktop-apps") json(res, 200, await manager.state(distro));
      else if (req.method === "POST" && ["/api/desktop-apps/launch", "/api/desktop-apps/install"].includes(url.pathname)) json(res, 200, await manager[url.pathname.endsWith("/install") ? "install" : "launch"](distro, body));
      else throw new Error("Unknown desktop application operation.");
    } catch (error) { json(res, 400, { error: error.message }); }
    return true;
  };
  route.manager = manager; route.dispose = () => manager.dispose(); return route;
}

export async function attachEmbeddedDisplays(server, manager, port, { spawn = spawnLinuxHelper } = {}) {
  const module = await import("ws").catch(async error => {
    if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    return import("./vendor/ws/wrapper.mjs");
  });
  const wss = new module.WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024, perMessageDeflate: false });
  server.on("upgrade", (req, socket, head) => {
    try {
      if (!req.socket.remoteAddress?.includes("127.0.0.1") && req.socket.remoteAddress !== "::1") throw new Error();
      if (![`http://127.0.0.1:${port}`, "http://127.0.0.1:5173"].includes(req.headers.origin)) throw new Error();
      const url = new URL(req.url, `http://127.0.0.1:${port}`), match = /^\/api\/desktop-apps\/sessions\/([^/]+)\/display$/.exec(url.pathname);
      const session = match && manager.sessions.get(match[1]), token = url.searchParams.get("token") || "";
      if (!session || session.state !== "running" || token.length !== session.token.length || !timingSafeEqual(Buffer.from(token), Buffer.from(session.token))) throw new Error();
      wss.handleUpgrade(req, socket, head, ws => {
        const child = spawn(session.distro, "connect", { socket: session.socket }, socketSource);
        session.viewers.add(ws); child.stderr.on("data", () => {});
        let stopped = false;
        const stop = () => { if (stopped) return; stopped = true; session.viewers.delete(ws); child.stdin.end(); ws.close(); };
        child.stdout.on("data", data => {
          if (ws.readyState !== 1 || ws.bufferedAmount > 16 * 1024 * 1024) { stop(); return; }
          child.stdout.pause(); ws.send(data, { binary: true }, error => { if (error) stop(); else child.stdout.resume(); });
        });
        ws.on("message", (data, binary) => {
          if (!binary) { stop(); return; }
          if (!child.stdin.write(data)) { ws.pause(); child.stdin.once("drain", () => ws.resume()); }
        });
        ws.once("close", stop); ws.once("error", stop); child.once("exit", stop); child.once("error", stop);
      });
    } catch { socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); }
  });
  return wss;
}
