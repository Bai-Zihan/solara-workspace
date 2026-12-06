import { EventEmitter } from "node:events";
import net from "node:net";

export function providerHost(host) {
  return typeof host === "string" && /^(?:[a-z0-9-]+\.)*(?:openai\.com|chatgpt\.com|deepseek\.com)$/.test(host);
}

export class CodexRpc extends EventEmitter {
  constructor(child, { proxy } = {}) {
    super(); this.child = child; this.proxy = proxy; this.requests = new Map(); this.sockets = new Map(); this.sequence = 0; this.buffer = ""; this.closed = false;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      this.buffer += chunk;
      if (this.buffer.length > 16 * 1024 * 1024) { this.fail(new Error("Codex response exceeded the frame limit")); return; }
      while (this.buffer.includes("\n")) {
        const end = this.buffer.indexOf("\n"), line = this.buffer.slice(0, end); this.buffer = this.buffer.slice(end + 1);
        try { this.frame(JSON.parse(line)); } catch { this.fail(new Error("Codex returned an invalid response")); return; }
      }
    });
    child.on("error", () => this.fail(new Error("Cannot start the WSL Codex runtime")));
    child.on("close", () => this.fail(new Error("The WSL Codex runtime disconnected")));
  }

  send(frame) {
    if (this.closed || this.child.stdin.destroyed) throw new Error("Codex is disconnected");
    this.child.stdin.write(JSON.stringify(frame) + "\n");
  }

  call(method, params = {}, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      const id = `solara-${++this.sequence}`;
      const timer = setTimeout(() => { this.requests.delete(id); reject(new Error("Codex request timed out; check login and network status")); }, timeoutMs);
      this.requests.set(id, { resolve, reject, timer });
      try { this.send({ kind: "rpc", message: { id, method, params } }); }
      catch (error) { clearTimeout(timer); this.requests.delete(id); reject(error); }
    });
  }

  notify(method, params) { this.send({ kind: "rpc", message: { method, ...(params ? { params } : {}) } }); }
  respond(id, result) { this.send({ kind: "rpc", message: { id, result } }); }

  frame(frame) {
    if (frame.kind === "rpc") {
      const value = frame.message;
      if (value.method) this.emit(value.id === undefined ? "notification" : "request", value);
      else if (this.requests.has(value.id)) {
        const request = this.requests.get(value.id); this.requests.delete(value.id); clearTimeout(request.timer);
        if (value.error) request.reject(new Error(value.error.message || "Codex request failed")); else request.resolve(value.result);
      }
    } else if (frame.kind === "proxy-open") {
      if (!providerHost(frame.host) || !/^[a-f0-9]{32}$/.test(frame.id) || this.sockets.size >= 24) { this.send({ kind: "proxy-close", id: frame.id }); return; }
      const address = this.proxy || { host: frame.host, port: 443 };
      const socket = net.connect(address.port, address.host);
      this.sockets.set(frame.id, socket);
      socket.setTimeout(300000, () => socket.destroy());
      socket.on("connect", () => {
        if (this.proxy) socket.write(Buffer.from(frame.data, "base64"));
        else this.send({ kind: "proxy-data", id: frame.id, data: Buffer.from("HTTP/1.1 200 Connection Established\r\n\r\n").toString("base64") });
      });
      socket.on("data", data => { if (!this.closed) this.send({ kind: "proxy-data", id: frame.id, data: data.toString("base64") }); });
      socket.on("error", () => {});
      socket.on("close", () => { this.sockets.delete(frame.id); if (!this.closed) this.send({ kind: "proxy-close", id: frame.id }); });
    } else if (frame.kind === "proxy-data") this.sockets.get(frame.id)?.write(Buffer.from(frame.data, "base64"));
    else if (frame.kind === "proxy-close") this.sockets.get(frame.id)?.destroy();
    else if (frame.kind === "fatal") this.fail(new Error(frame.error || "Codex cannot start"));
    else if (frame.kind === "exit") this.fail(new Error("The Codex process exited"));
  }

  fail(error) {
    if (this.closed) return;
    this.closed = true;
    if (!this.child.stdin.destroyed) this.child.stdin.end();
    for (const request of this.requests.values()) { clearTimeout(request.timer); request.reject(error); }
    this.requests.clear();
    for (const socket of this.sockets.values()) socket.destroy();
    this.sockets.clear();
    this.emit("disconnect", error);
  }

  close() {
    if (!this.closed) { try { this.send({ kind: "shutdown" }); this.child.stdin.end(); } catch {} }
    this.fail(new Error("Codex connection closed"));
  }
}
