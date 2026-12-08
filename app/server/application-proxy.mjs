import { execFile } from "node:child_process";
import { createConnection } from "node:net";
import { readFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { spawnLinuxHelper } from "./runtime.mjs";

const execute = promisify(execFile);
const source = readFileSync(new URL("./application_proxy.py", import.meta.url), "utf8");
const windowBytes = 128 * 1024, chunkBytes = 16384;
const settingsScript = `$ErrorActionPreference='Stop'
$p=Get-ItemProperty -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
[PSCustomObject]@{enabled=[bool]$p.ProxyEnable;server=[string]$p.ProxyServer;pac=[bool]$p.AutoConfigURL}|ConvertTo-Json -Compress`;

export function localApplicationProxy(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !["host", "port"].includes(key))
    || !["127.0.0.1", "localhost", "::1"].includes(value.host) || !Number.isInteger(value.port) || value.port < 1 || value.port > 65535) return null;
  return { host: value.host === "localhost" ? "127.0.0.1" : value.host, port: value.port };
}

export function windowsApplicationProxy(settings) {
  if (settings?.enabled !== true || settings.pac || typeof settings.server !== "string" || settings.server.length > 2048) return null;
  const parse = value => {
    try {
      const url = new URL(value.includes("://") ? value : "http://" + value);
      if (url.protocol !== "http:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
      return localApplicationProxy({ host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port || "80") });
    } catch { return null; }
  };
  const server = settings.server.trim();
  if (!server.includes("=")) return parse(server);
  const entries = server.split(";").map(part => part.trim().split("="));
  if (entries.some(entry => entry.length !== 2) || new Set(entries.map(entry => entry[0])).size !== entries.length) return null;
  const protocols = Object.fromEntries(entries), http = parse(protocols.http || ""), https = parse(protocols.https || "");
  return http && https && http.host === https.host && http.port === https.port ? http : null;
}

export async function readWindowsApplicationProxy({ run = execute, platform = process.platform, environment = process.env } = {}) {
  if (platform !== "win32") return null;
  try {
    const powershell = path.join(environment.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
    const { stdout } = await run(powershell, ["-NoProfile", "-NonInteractive", "-Command", settingsScript], { windowsHide: true, timeout: 4000, maxBuffer: 64 * 1024, encoding: "utf8" });
    return windowsApplicationProxy(JSON.parse(stdout.replace(/^\uFEFF/, "")));
  } catch { return null; }
}

export class ApplicationProxy {
  constructor(distro, configuration, { spawn = spawnLinuxHelper, connect = createConnection, startupMs = 10000, connectMs = 8000 } = {}) {
    this.configuration = localApplicationProxy(configuration);
    if (!this.configuration) throw new Error("Invalid local application proxy.");
    this.streams = new Map(); this.closed = false; this.connectMs = connectMs;
    this.ready = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
    this.child = spawn(distro, "proxy", {}, source);
    this.child.stderr.on("data", () => {}); this.child.stdin.on("error", () => this.dispose());
    this.child.once("error", () => this.dispose()); this.child.once("exit", () => this.dispose());
    this.timer = setTimeout(() => this.dispose(), startupMs);
    let buffer = "";
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", data => {
      buffer += data;
      while (buffer.includes("\n")) {
        const end = buffer.indexOf("\n"), line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        if (line.length > 64 * 1024) { this.dispose(); return; }
        try { this.receive(JSON.parse(line), connect); } catch { this.dispose(); return; }
      }
      if (buffer.length > 64 * 1024) this.dispose();
    });
  }
  send(message) {
    if (this.closed) return;
    if (this.child.stdin.writableLength > 16 * 1024 * 1024) { this.dispose(); return; }
    try { this.child.stdin.write(JSON.stringify(message) + "\n"); } catch { this.dispose(); }
  }
  receive(message, connect) {
    if (message?.event === "ready") {
      if (this.port || !Number.isInteger(message.port) || message.port < 1 || message.port > 65535) throw new Error();
      this.port = message.port; clearTimeout(this.timer); this.resolve(this); return;
    }
    if (!message || !Number.isSafeInteger(message.id) || message.id < 1) throw new Error();
    if (message.event === "open") {
      if (!this.port || this.streams.size >= 64 || this.streams.has(message.id)) { this.send({ event: "close", id: message.id }); return; }
      const socket = connect({ ...this.configuration, allowHalfOpen: true });
      const state = { socket, inflight: 0, timer: setTimeout(() => socket.destroy(), this.connectMs) };
      this.streams.set(message.id, state); socket.setNoDelay?.(true);
      socket.once("connect", () => { clearTimeout(state.timer); socket.setTimeout(180000, () => socket.destroy()); this.send({ event: "connected", id: message.id }); });
      socket.on("data", data => {
        state.inflight += data.length;
        for (let offset = 0; offset < data.length; offset += chunkBytes) this.send({ event: "data", id: message.id, data: data.subarray(offset, offset + chunkBytes).toString("base64") });
        if (state.inflight >= windowBytes) socket.pause();
      });
      socket.once("end", () => this.send({ event: "end", id: message.id }));
      socket.once("error", () => {});
      socket.once("close", () => { clearTimeout(state.timer); this.streams.delete(message.id); this.send({ event: "close", id: message.id }); });
      return;
    }
    const state = this.streams.get(message.id);
    if (!state) return;
    if (message.event === "data") {
      if (typeof message.data !== "string" || message.data.length > 22000) throw new Error();
      const data = Buffer.from(message.data, "base64");
      if (!data.length || data.length > chunkBytes || data.toString("base64") !== message.data) throw new Error();
      if (state.socket.writableLength > 512 * 1024) { state.socket.destroy(); return; }
      state.socket.write(data, error => { if (!error) this.send({ event: "credit", id: message.id, bytes: data.length }); });
    } else if (message.event === "credit") {
      if (!Number.isInteger(message.bytes) || message.bytes < 1 || message.bytes > state.inflight) throw new Error();
      state.inflight -= message.bytes;
      if (state.inflight < windowBytes) state.socket.resume();
    } else if (message.event === "end") state.socket.end();
    else if (message.event === "close") state.socket.destroy();
    else throw new Error();
  }
  dispose() {
    if (this.closed) return;
    this.closed = true; clearTimeout(this.timer); this.reject(new Error("The application network connection could not start."));
    for (const state of this.streams.values()) { clearTimeout(state.timer); state.socket.destroy(); } this.streams.clear();
    this.child.stdin.end();
  }
}
