import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";
import { createCachedLoader } from "./cache.mjs";

const source = readFileSync(new URL("./linux_runtime.py", import.meta.url), "utf8");
// Send helper source and options over stdin, outside Windows argument quoting.
const bootstrap = "import json,sys; b=json.loads(sys.stdin.buffer.readline()); exec(compile(b['source'],'solara-runtime','exec'), {'__name__':'__main__','SOLARA_BOOTSTRAP':b})";
const HISTORY_BYTES = 1024 * 1024;

export function spawnLinuxRuntime(distro, action, options) {
  return spawnLinuxHelper(distro, action, options, source);
}

export function spawnLinuxHelper(distro, action, options, helperSource, { linuxUser } = {}) {
  const child = spawn("wsl.exe", ["-d", distro, ...(linuxUser ? ["-u", linuxUser] : []), "--", "python3", "-u", "-c", bootstrap], {
    windowsHide: true, stdio: ["pipe", "pipe", "pipe"]
  });
  child.stdin.on("error", () => {});
  child.stdin.write(`${JSON.stringify({ source: helperSource, action, options })}\n`);
  return child;
}

function readMessages(child, receive) {
  let pending = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    pending += chunk;
    if (pending.length > 8 * 1024 * 1024) {
      child.kill();
      receive({ type: "error", error: "Invalid runtime response" });
      return;
    }
    while (pending.includes("\n")) {
      const end = pending.indexOf("\n");
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      try { receive(JSON.parse(line)); }
      catch { receive({ type: "error", error: "Unable to decode the Linux runtime response" }); }
    }
  });
}

function runtimeFailure(stderr) {
  const text = Buffer.concat(stderr).toString("utf8").replaceAll("\0", "").trim();
  return text.includes("python3") ? "Python 3 is required in this WSL distribution." : "The Linux runtime disconnected. Check WSL access and retry.";
}

export function callLinuxRuntime(distro, action, options = {}) {
  return callLinuxHelper(distro, action, options, source);
}

export function callLinuxHelper(distro, action, options, helperSource, { timeoutMs = 30_000, linuxUser } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnLinuxHelper(distro, action, options, helperSource, { linuxUser });
    const stderr = [];
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(value);
    };
    const timer = timeoutMs ? setTimeout(() => {
      child.kill();
      finish(new Error("The WSL operation timed out."));
    }, timeoutMs) : undefined;
    child.stderr.on("data", (chunk) => { if (stderr.length < 20) stderr.push(chunk); });
    readMessages(child, (message) => {
      if (message.ok === true) finish(null, message.result);
      else if (message.ok === false) finish(new Error(message.error));
      else if (message.type === "error") finish(new Error(message.error));
    });
    child.on("error", (error) => finish(error));
    child.on("close", () => finish(new Error(runtimeFailure(stderr))));
    child.stdin.end();
  });
}

export class TerminalSessions {
  constructor({ spawnBridge = spawnLinuxRuntime, historyBytes = HISTORY_BYTES } = {}) {
    this.spawnBridge = spawnBridge;
    this.historyBytes = historyBytes;
    this.sessions = new Map();
  }

  describe(session) {
    const { id, clientKey, distro, title, cwd, pid, state, exitCode, createdAt, cols, rows, foregroundBusy } = session;
    return { id, clientKey, distro, title, cwd, pid, state, exitCode, createdAt, cols, rows, foregroundBusy };
  }

  get(id) {
    const session = this.sessions.get(id);
    if (!session) throw new Error("Terminal session not found");
    return session;
  }

  list(distro) {
    return [...this.sessions.values()].filter(item => !distro || item.distro === distro).map(item => this.describe(item));
  }

  async create({ clientKey, distro, cwd, title, cols = 100, rows = 28 }) {
    if (typeof clientKey !== "string" || !/^[\w-]{1,120}$/.test(clientKey)) throw new Error("Invalid terminal client key");
    const existing = [...this.sessions.values()].find(item => item.clientKey === clientKey && item.distro === distro);
    if (existing) { await existing.ready; return this.describe(existing); }
    if ([...this.sessions.values()].filter(item => item.state === "running" || item.state === "starting").length >= 12) {
      throw new Error("At most 12 terminal sessions may be open. End an unused session in Activity Monitor.");
    }
    for (const [id, item] of this.sessions) {
      if (this.sessions.size < 50) break;
      if (item.state === "exited" || item.state === "error") this.sessions.delete(id);
    }
    const session = { id: randomUUID(), clientKey, distro, cwd: cwd || "~", title: String(title || "Terminal").slice(0, 80),
      createdAt: Date.now(), state: "starting", cols, rows, pid: null, exitCode: null,
      history: [], bytes: 0, seq: 0, listeners: new Set(), child: null };
    this.sessions.set(session.id, session);
    session.ready = new Promise((resolve, reject) => {
      const child = this.spawnBridge(distro, "terminal", { cwd, cols, rows });
      session.child = child;
      const stderr = [];
      let started = false;
      const timer = setTimeout(() => {
        this.end(session.id);
        reject(new Error("Unable to start the WSL terminal. Check Python 3 and shell startup files."));
      }, 25_000);
      child.stderr.on("data", chunk => { if (stderr.length < 20) stderr.push(chunk); });
      readMessages(child, message => {
        if (message.type === "ready") {
          started = true;
          clearTimeout(timer);
          Object.assign(session, { state: "running", pid: message.pid, cwd: message.cwd });
          resolve();
          this.publish(session, { type: "state", session: this.describe(session) });
        } else if (message.type === "cwd") {
          session.cwd = message.cwd;
          this.publish(session, message);
        } else if (message.type === "foreground") {
          session.foregroundBusy = message.busy;
          this.publish(session, { type: "state", session: this.describe(session) });
        } else if (message.type === "data" || message.type === "notice") {
          this.publish(session, message);
        } else if (message.type === "exit" || message.type === "error") {
          clearTimeout(timer);
          session.state = message.type === "exit" ? "exited" : "error";
          session.exitCode = message.code ?? null;
          this.publish(session, { ...message, session: this.describe(session) });
          if (!started) reject(new Error(message.error || "Terminal exited before it was ready"));
        }
      });
      child.on("error", error => {
        clearTimeout(timer);
        session.state = "error";
        this.publish(session, { type: "error", error: error.message, session: this.describe(session) });
        reject(error);
      });
      child.on("close", () => {
        clearTimeout(timer);
        if (session.state === "running" || session.state === "starting" || session.state === "closing") {
          session.state = "error";
          this.publish(session, { type: "error", error: runtimeFailure(stderr), session: this.describe(session) });
        }
        if (!started) reject(new Error(runtimeFailure(stderr)));
      });
    });
    try { await session.ready; }
    catch (error) { this.sessions.delete(session.id); throw error; }
    return this.describe(session);
  }

  publish(session, message) {
    const event = { ...message, seq: ++session.seq };
    const bytes = Buffer.byteLength(JSON.stringify(event));
    session.history.push({ event, bytes });
    session.bytes += bytes;
    while (session.bytes > this.historyBytes && session.history.length > 1) session.bytes -= session.history.shift().bytes;
    for (const listener of session.listeners) listener(event);
  }

  subscribe(id, after, listener) {
    const session = this.get(id);
    listener({ type: "state", session: this.describe(session) });
    if (session.history.length && after < session.history[0].event.seq - 1) listener({ type: "reset" });
    for (const { event } of session.history) if (event.seq > after) listener(event);
    session.listeners.add(listener);
    return () => session.listeners.delete(listener);
  }

  input(id, data, encoding = "utf8", isCommand = false) {
    const session = this.get(id);
    if (session.state !== "running") throw new Error("Terminal is not running");
    if (isCommand && session.foregroundBusy) throw new Error("A foreground program is running. Use the terminal directly, or interrupt it first.");
    if (typeof data !== "string" || data.length > 16384 || !["utf8", "base64"].includes(encoding)) throw new Error("Invalid terminal input");
    session.child.stdin.write(`${JSON.stringify({ type: isCommand ? "command" : "input", data: Buffer.from(data, encoding).toString("base64") })}\n`);
  }

  resize(id, cols, rows) {
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 20 || cols > 500 || rows < 4 || rows > 200) throw new Error("Invalid terminal dimensions");
    const session = this.get(id);
    if (session.state !== "running") return;
    Object.assign(session, { cols, rows });
    session.child.stdin.write(`${JSON.stringify({ type: "resize", cols, rows })}\n`);
  }

  end(id) {
    const session = this.get(id);
    if (session.state !== "running" && session.state !== "starting") return;
    session.state = "closing";
    session.child.stdin.end(`${JSON.stringify({ type: "end" })}\n`);
  }

  dispose() {
    for (const session of this.sessions.values()) this.end(session.id);
  }
}

export function checkRuntimeRequest(req, port) {
  const origins = new Set([`http://127.0.0.1:${port}`, "http://127.0.0.1:5173"]);
  if (req.headers.origin && !origins.has(req.headers.origin)) throw new Error("Untrusted request origin");
  if (req.headers["sec-fetch-site"] === "cross-site" && !req.headers.origin) throw new Error("Cross-site requests are not allowed");
  if (req.method === "POST" && !req.headers["content-type"]?.startsWith("application/json")) throw new Error("JSON content type is required");
}

export function createRuntimeRouter({ getDistro, readBody, json, port, stateDirectory, terminals = new TerminalSessions() }) {
  const cached = new Map();
  const previousCpu = new Map();
  const options = body => stateDirectory ? { ...body, stateDirectory } : body;
  const snapshot = distro => {
    if (!cached.has(distro)) cached.set(distro, createCachedLoader(async () => {
      const result = await callLinuxRuntime(distro, "overview", options({}));
      const now = Date.now();
      for (const item of result.processes) {
        const key = `${distro}:${item.pid}:${item.identity}`;
        const previous = previousCpu.get(key);
        item.cpuPercent = previous ? Math.max(0, (item.cpuSeconds - previous.cpu) / ((now - previous.at) / 1000) * 100)
          : item.elapsedSeconds > 0 ? item.cpuSeconds / item.elapsedSeconds * 100 : 0;
        previousCpu.set(key, { at: now, cpu: item.cpuSeconds });
      }
      for (const [key, sample] of previousCpu) if (now - sample.at > 60_000) previousCpu.delete(key);
      return result;
    }, 1500));
    return cached.get(distro)();
  };

  async function route(req, res, url) {
    if (!/^\/api\/(terminals|activity|jobs|processes)(\/|$)/.test(url.pathname)) return false;
    try {
      checkRuntimeRequest(req, port);
      const body = req.method === "POST" ? JSON.parse(await readBody(req) || "{}") : {};
      const requested = body.distro || url.searchParams.get("distro");
      const distro = await getDistro(requested);
      const parts = url.pathname.split("/").filter(Boolean);
      const resource = parts[1];
      const id = parts[2];
      const action = parts[3];
      let result;
      if (resource === "terminals" && !id && req.method === "GET") result = terminals.list(distro);
      else if (resource === "terminals" && !id && req.method === "POST") {
        if (body.sessionId) {
          const session = terminals.get(body.sessionId);
          if (session.distro !== distro) throw new Error("Terminal belongs to another distribution");
          result = terminals.describe(session);
        } else result = await terminals.create({ clientKey: body.clientKey, distro, cwd: body.cwd, title: body.title });
      } else if (resource === "terminals" && id) {
        const session = terminals.get(id);
        if (session.distro !== distro) throw new Error("Terminal belongs to another distribution");
        if (action === "events" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "Connection": "keep-alive", "X-Accel-Buffering": "no" });
          res.flushHeaders();
          const send = event => {
            if (res.destroyed || res.writableEnded) return;
            if (res.writableLength > 1024 * 1024) { res.destroy(); return; }
            res.write(`${event.seq ? `id: ${event.seq}\n` : ""}data: ${JSON.stringify(event)}\n\n`);
          };
          const after = Math.max(Number(req.headers["last-event-id"]) || 0, Number(url.searchParams.get("after")) || 0);
          const unsubscribe = terminals.subscribe(id, after, send);
          const timer = setInterval(() => { if (!res.destroyed) res.write(": keepalive\n\n"); }, 15_000);
          res.on("close", () => { clearInterval(timer); unsubscribe(); });
          return true;
        }
        if (req.method !== "POST") throw new Error("Unsupported terminal request");
        if (action === "input") terminals.input(id, body.data, body.encoding, body.command === true);
        else if (action === "resize") terminals.resize(id, body.cols, body.rows);
        else if (action === "end") terminals.end(id);
        else throw new Error("Unsupported terminal action");
        result = { ok: true };
      } else if (resource === "activity" && req.method === "GET") {
        result = { ...await snapshot(distro), sessions: terminals.list(distro), distro };
      } else if (resource === "jobs" && !id && req.method === "POST") {
        result = await callLinuxRuntime(distro, "job-start", options({ command: body.command, cwd: body.cwd, title: body.title }));
      } else if (resource === "jobs" && id && action === "log" && req.method === "GET") {
        result = await callLinuxRuntime(distro, "job-log", options({ id }));
        result.text = stripVTControlCharacters(result.text);
      } else if (resource === "jobs" && id && action === "signal" && req.method === "POST") {
        if (!["TERM", "KILL"].includes(body.signal)) throw new Error("Unsupported signal");
        result = await callLinuxRuntime(distro, "job-stop", options({ id, signal: body.signal }));
      } else if (resource === "processes" && action === "signal" && req.method === "POST") {
        if (!["TERM", "KILL"].includes(body.signal) || !Number.isSafeInteger(body.pid) || body.pid <= 1 || typeof body.identity !== "string") throw new Error("Invalid process signal request");
        result = await callLinuxRuntime(distro, "process-signal", { pid: body.pid, identity: body.identity, signal: body.signal });
      } else throw new Error("Unsupported runtime request");
      if (req.method === "POST") cached.get(distro)?.invalidate();
      json(res, 200, result);
    } catch (error) {
      if (!res.headersSent) json(res, 400, { error: error.message });
      else res.end();
    }
    return true;
  }
  route.dispose = () => terminals.dispose();
  return route;
}
