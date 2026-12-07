import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { callLinuxHelper, spawnLinuxHelper } from "./runtime.mjs";
import { CodexRpc } from "./codex-rpc.mjs";
import { aiProvider, aiModel, publicAiError, validateApiCredential } from "./ai-policy.mjs";
import { APP_VERSION } from "../shared/version.mjs";
export { aiProvider, aiModel, validateApiCredential } from "./ai-policy.mjs";

const execute = promisify(execFile);
const helper = readFileSync(new URL("./linux_codex.py", import.meta.url), "utf8");
const instructions = readFileSync(new URL("./solara-context.md", import.meta.url), "utf8");
export function approvalResult(method, accepted) {
  if (["item/commandExecution/requestApproval", "item/fileChange/requestApproval"].includes(method)) return { decision: accepted ? "accept" : "decline" };
  throw new Error("Unsupported approval request");
}
function safeError(error) {
  return publicAiError(error);
}
function itemView(item) {
  if (!item || !item.id) return null;
  if (item.type === "agentMessage") return { id: item.id, type: "assistant", text: String(item.text || "").slice(-200000) };
  if (item.type === "userMessage") return { id: item.id, type: "user", text: (item.content || []).filter(value => value.type === "text").map(value => value.text).join("\n").slice(0, 32000) };
  if (item.type === "commandExecution") return { id: item.id, type: "command", command: item.command, cwd: item.cwd, output: String(item.aggregatedOutput || "").slice(-64000), status: item.status, exitCode: item.exitCode };
  if (item.type === "fileChange") return { id: item.id, type: "files", status: item.status, changes: (item.changes || []).slice(0, 50).map(value => ({ path: value.path, kind: value.kind, diff: String(value.diff || "").slice(0, 64000) })) };
  if (item.type === "plan") return { id: item.id, type: "assistant", text: String(item.text || "").slice(-32000) };
  return null;
}

async function linuxPath(distro, windowsPath) {
  const result = await execute("wsl.exe", ["-d", distro, "--exec", "wslpath", "-u", windowsPath.replaceAll("\\", "/")], { windowsHide: true, timeout: 10000 });
  return result.stdout.trim();
}

export class AiManager {
  constructor({ root, stateDirectory, testHome, proxy, makeClient } = {}) {
    this.root = root; this.stateDirectory = stateDirectory; this.testHome = testHome; this.proxy = proxy; this.makeClient = makeClient;
    this.clients = new Map(); this.chats = new Map(); this.credentials = new Map(); this.paths = new Map(); this.disposed = false;
  }

  async pathsFor(distro) {
    if (!this.paths.has(distro)) this.paths.set(distro, (async () => ({
      bundle: await linuxPath(distro, fileURLToPath(new URL("./bin/runtime", import.meta.url))),
      solaraPath: this.root ? await linuxPath(distro, this.root) : null, manifest: JSON.parse(readFileSync(new URL("./bin/codex-manifest.json", import.meta.url), "utf8")),
      ...(this.stateDirectory ? { stateDirectory: this.stateDirectory } : {}), ...(this.testHome ? { testHome: this.testHome } : {})
    }))());
    return this.paths.get(distro);
  }

  configure(input) {
    const value = validateApiCredential(input);
    for (const chat of this.chats.values()) if (chat.provider === value.provider && ["running", "starting", "approval"].includes(chat.state)) throw new Error("Stop this provider's current task before changing its API key");
    for (const [key, client] of this.clients) if (key.endsWith(":" + value.provider)) { client.then(value => value.rpc.close()).catch(() => {}); this.clients.delete(key); }
    if (value.clear) this.credentials.delete(value.provider); else this.credentials.set(value.provider, value);
    return { provider: value.provider, configured: !value.clear, model: value.model };
  }

  async client(distro, provider) {
    if (this.disposed) throw new Error("The assistant is shutting down");
    provider = aiProvider(provider);
    if (provider !== "account" && !this.credentials.has(provider)) throw new Error("Enter your API key in the desktop login panel first");
    const key = distro + ":" + provider;
    if (!this.clients.has(key)) {
      const promise = (async () => {
        let rpc;
        if (this.makeClient) rpc = await this.makeClient(distro, provider);
        else {
          const options = { ...await this.pathsFor(distro), provider, ...this.credentials.get(provider) };
          const child = spawnLinuxHelper(distro, "launch", options, helper);
          child.stderr.resume();
          rpc = new CodexRpc(child, { proxy: this.proxy });
        }
        const client = { rpc, distro, provider };
        rpc.on("notification", message => this.notification(client, message));
        rpc.on("request", message => this.request(client, message));
        rpc.on("disconnect", error => {
          if (this.clients.get(key) === promise) this.clients.delete(key);
          for (const chat of this.chats.values()) if (chat.client === client) { chat.state = "interrupted"; chat.error = safeError(error); chat.approvals.clear(); this.publish(chat); }
        });
        await rpc.call("initialize", { clientInfo: { name: "solara_workspace", title: "Solara Workspace", version: APP_VERSION }, capabilities: { experimentalApi: false } }, 60000);
        rpc.notify("initialized");
        return client;
      })();
      this.clients.set(key, promise);
      promise.catch(() => { if (this.clients.get(key) === promise) this.clients.delete(key); });
    }
    return this.clients.get(key);
  }

  async status(distro, provider = "account") {
    provider = aiProvider(provider);
    const paths = this.makeClient ? {} : await this.pathsFor(distro);
    const result = { provider, configured: provider === "account" || this.credentials.has(provider), solaraPath: paths.solaraPath, models: [], account: null, requiresLogin: provider === "account" };
    if (!result.configured) return result;
    const client = await this.client(distro, provider);
    const account = await client.rpc.call("account/read", { refreshToken: false });
    result.login = client.login || null;
    if (provider === "account") {
      result.account = account.account ? { type: account.account.type, email: account.account.email, planType: account.account.planType } : null;
      result.requiresLogin = !result.account;
    }
    if (provider === "account" && result.account) {
      try { result.models = ((await client.rpc.call("model/list", { limit: 50 })).data || []).map(value => ({ id: value.model, name: value.displayName, isDefault: value.isDefault })); } catch {}
    } else if (provider === "deepseek") result.models = [{ id: "deepseek-flash", name: "DeepSeek Flash" }, { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro" }];
    return result;
  }

  async login(distro, action, input = {}) {
    const client = await this.client(distro, "account");
    if (action === "start" || action === "browser") { const result = await client.rpc.call("account/login/start", action === "start" ? { type: "chatgptDeviceCode" } : { type: "chatgpt", useHostedLoginSuccessPage: true }, 60000); client.login = { pending: true }; return result; }
    if (action === "cancel") return client.rpc.call("account/login/cancel", { loginId: input.loginId });
    if (action === "logout") {
      if ([...this.chats.values()].some(chat => chat.client === client && ["running", "starting", "approval"].includes(chat.state))) throw new Error("Stop the current account task before signing out");
      return client.rpc.call("account/logout");
    }
    throw new Error("Unsupported account action");
  }

  async list(distro, provider) {
    const client = await this.client(distro, provider);
    const result = await client.rpc.call("thread/list", { limit: 30 });
    return { entries: (result.data || []).map(value => ({ id: value.id, title: value.name || value.preview || "新对话", cwd: value.cwd, updatedAt: value.updatedAt })) };
  }

  async start(distro, input) {
    const provider = aiProvider(input.provider), model = aiModel(input.model);
    if (input.consent !== true) throw new Error("Confirm that the selected project content may be sent to this provider");
    const mode = input.mode === "write" ? "write" : "read";
    const path = this.makeClient ? input.path : (await callLinuxHelper(distro, "workspace", { ...await this.pathsFor(distro), path: input.path }, helper)).path;
    const client = await this.client(distro, provider);
    const params = { cwd: path, sandbox: mode === "write" ? "workspace-write" : "read-only", approvalPolicy: "on-request", approvalsReviewer: "user",
      developerInstructions: instructions + `\nSelected WSL distro: ${distro}\nSelected project: ${path}\nPermission mode: ${mode === "write" ? "project writes allowed, extra permissions require user approval" : "read only; do not request elevated permissions"}`,
      ...(model ? { model } : {}) };
    const active = this.chats.get(input.resume);
    if (active && active.client === client && active.cwd === path && ["running", "starting", "approval"].includes(active.state)) return this.snapshot(active);
    let result;
    if (input.resume) {
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(input.resume)) throw new Error("Invalid conversation id");
      const previous = await client.rpc.call("thread/read", { threadId: input.resume, includeTurns: false });
      if (previous.thread.cwd !== path) throw new Error("Select the original project before resuming this conversation");
      result = await client.rpc.call("thread/resume", { ...params, threadId: input.resume, excludeTurns: true });
    } else result = await client.rpc.call("thread/start", params);
    const thread = result.thread;
    const previous = this.chats.get(thread.id);
    if (previous && ["running", "starting", "approval"].includes(previous.state)) return this.snapshot(previous);
    const chat = { id: thread.id, provider, distro, cwd: path, mode, model, client, state: "idle", items: [], approvals: new Map(), listeners: new Set(), version: 0, turnId: null, diff: "", error: "" };
    this.chats.set(chat.id, chat);
    if (input.resume) {
      const history = await client.rpc.call("thread/read", { threadId: thread.id, includeTurns: true });
      chat.items = (history.thread.turns || []).flatMap(turn => (turn.items || []).map(itemView).filter(Boolean)).slice(-150);
    }
    return this.snapshot(chat);
  }

  chat(id) { const chat = this.chats.get(id); if (!chat) throw new Error("Reopen this conversation after reconnecting the assistant"); return chat; }
  snapshot(chat) {
    let budget = 800000;
    const items = [];
    for (const item of [...chat.items].reverse()) {
      const size = Buffer.byteLength(JSON.stringify(item));
      if (size > budget) break;
      items.unshift(item); budget -= size;
    }
    return { id: chat.id, provider: chat.provider, distro: chat.distro, cwd: chat.cwd, mode: chat.mode, model: chat.model,
      state: chat.state, items, approvals: [...chat.approvals.values()].map(({ nativeId, method, ...value }) => value), version: chat.version, turnId: chat.turnId, diff: chat.diff, error: chat.error };
  }
  publish(chat) {
    chat.version++;
    if (!chat.timer) chat.timer = setTimeout(() => { chat.timer = null; const snapshot = this.snapshot(chat); for (const listener of chat.listeners) listener(snapshot); }, 80);
  }
  subscribe(id, listener) { const chat = this.chat(id); chat.listeners.add(listener); listener(this.snapshot(chat)); return () => chat.listeners.delete(listener); }

  async turn(id, input) {
    const chat = this.chat(id);
    if (["running", "starting", "approval"].includes(chat.state)) throw new Error("Wait for this task or stop it before sending another request");
    if (typeof input.text !== "string" || !input.text.trim() || input.text.length > 32000) throw new Error("Enter a request shorter than 32000 characters");
    chat.error = ""; chat.state = "starting"; chat.stopRequested = false; this.publish(chat);
    try {
      const result = await chat.client.rpc.call("turn/start", { threadId: id, input: [{ type: "text", text: input.text }],
        sandboxPolicy: chat.mode === "write" ? { type: "workspaceWrite", writableRoots: [chat.cwd], networkAccess: false } : { type: "readOnly", networkAccess: false },
        approvalPolicy: "on-request", approvalsReviewer: "user" });
      chat.turnId = result.turn.id;
      if (chat.stopRequested) { await chat.client.rpc.call("turn/interrupt", { threadId: id, turnId: chat.turnId }); chat.state = "interrupted"; }
      else if (chat.state === "starting") chat.state = "running";
      this.publish(chat); return { ok: true };
    } catch (error) { chat.state = "failed"; chat.error = safeError(error); this.publish(chat); throw error; }
  }

  async stop(id) {
    const chat = this.chat(id);
    chat.stopRequested = true;
    for (const approval of chat.approvals.values()) {
      try { chat.client.rpc.respond(approval.nativeId, approval.method === "item/tool/requestUserInput" ? { answers: {} } : approvalResult(approval.method, false)); } catch {}
    }
    chat.approvals.clear();
    if (chat.turnId) await chat.client.rpc.call("turn/interrupt", { threadId: id, turnId: chat.turnId });
    chat.state = "interrupted"; this.publish(chat); return { ok: true };
  }

  async decide(id, input) {
    const chat = this.chat(id), approval = chat.approvals.get(input.approvalId);
    if (!approval) throw new Error("This approval is no longer pending; refresh the task");
    let response;
    if (approval.method === "item/tool/requestUserInput") {
      const answers = {};
      for (const question of approval.questions || []) {
        const text = input.answers?.[question.id];
        if (typeof text !== "string" || !text.trim() || text.length > 4000) throw new Error("Answer each question before continuing");
        answers[question.id] = { answers: [text] };
      }
      response = { answers };
    } else {
      if (input.accept !== true && input.accept !== false) throw new Error("Choose approve or decline");
      if (input.accept && chat.mode !== "write") throw new Error("Read-only conversations cannot grant extra execution or write permissions");
      response = approvalResult(approval.method, input.accept);
    }
    chat.approvals.delete(input.approvalId); chat.state = chat.approvals.size ? "approval" : "running";
    chat.client.rpc.respond(approval.nativeId, response);
    this.publish(chat); return { ok: true };
  }

  notification(client, { method, params = {} }) {
    if (method === "account/login/completed") { client.login = { pending: false, success: params.success, error: params.error ? safeError({ message: params.error }) : "" }; return; }
    const id = params.threadId || params.thread?.id, chat = this.chats.get(id);
    if (!chat || chat.client !== client) return;
    if (method === "turn/started") { chat.turnId = params.turn.id; chat.state = "running"; }
    else if (method === "turn/completed") { chat.state = params.turn.status === "failed" ? "failed" : params.turn.status === "interrupted" ? "interrupted" : "idle"; chat.error = params.turn.error ? safeError(params.turn.error) : ""; chat.approvals.clear(); }
    else if (method === "item/started" || method === "item/completed") {
      const value = itemView(params.item);
      if (value) { const index = chat.items.findIndex(item => item.id === value.id); if (index < 0) chat.items.push(value); else chat.items[index] = { ...chat.items[index], ...value }; }
    } else if (method === "item/agentMessage/delta" || method === "item/commandExecution/outputDelta") {
      let item = chat.items.find(item => item.id === params.itemId);
      if (!item) { item = { id: params.itemId, type: method.includes("agentMessage") ? "assistant" : "command", text: "", output: "" }; chat.items.push(item); }
      const key = item.type === "assistant" ? "text" : "output";
      item[key] = ((item[key] || "") + (params.delta || "")).slice(-100000);
    } else if (method === "turn/diff/updated") chat.diff = String(params.diff || "").slice(0, 200000);
    else if (method === "serverRequest/resolved") { for (const [key, value] of chat.approvals) if (value.nativeId === params.requestId) chat.approvals.delete(key); if (!chat.approvals.size && chat.state === "approval") chat.state = "running"; }
    else if (method === "error") { chat.error = safeError(params.error || params); if (!params.willRetry) chat.state = "failed"; }
    else return;
    chat.items = chat.items.slice(-150); this.publish(chat);
  }

  request(client, value) {
    const params = value.params || {}, chat = this.chats.get(params.threadId);
    if (!chat || chat.client !== client) { client.rpc.respond(value.id, { decision: "decline" }); return; }
    if (!["item/commandExecution/requestApproval", "item/fileChange/requestApproval", "item/tool/requestUserInput"].includes(value.method)) {
      client.rpc.send({ kind: "rpc", message: { id: value.id, error: { code: -32601, message: "This client does not grant this permission type" } } }); return;
    }
    if (chat.mode === "read" && value.method !== "item/tool/requestUserInput") {
      client.rpc.respond(value.id, approvalResult(value.method, false));
      chat.items.push({ id: randomUUID(), type: "notice", text: "只读模式已拒绝额外执行或写入权限。需要修改时，请新建“允许修改项目”的对话。" }); this.publish(chat); return;
    }
    if (params.command?.length > 16000) { client.rpc.respond(value.id, approvalResult(value.method, false)); return; }
    if (value.method === "item/tool/requestUserInput" && params.questions?.some(question => question.isSecret)) { client.rpc.respond(value.id, { answers: {} }); return; }
    const approval = { id: randomUUID(), nativeId: value.id, method: value.method, type: value.method.includes("requestUserInput") ? "input" : value.method.includes("fileChange") ? "files" : "command",
      command: params.command, cwd: params.cwd, reason: params.reason, itemId: params.itemId, questions: params.questions };
    chat.approvals.set(approval.id, approval); chat.state = "approval"; this.publish(chat);
  }

  dispose() { this.disposed = true; for (const chat of this.chats.values()) if (chat.timer) clearTimeout(chat.timer); for (const promise of this.clients.values()) promise.then(value => value.rpc.close()).catch(() => {}); }
}

export function createAiRouter({ manager, getDistro, readBody, json }) {
  return async (req, res, url) => {
    if (!url.pathname.startsWith("/api/ai/")) return false;
    try {
      const body = req.method === "POST" ? JSON.parse(await readBody(req) || "{}") : {};
      const distro = await getDistro(body.distro || url.searchParams.get("distro"));
      const parts = url.pathname.split("/").filter(Boolean), resource = parts[2], id = parts[3], action = parts[4];
      let result;
      if (req.method === "GET" && resource === "status") result = await manager.status(distro, url.searchParams.get("provider") || "account");
      else if (req.method === "POST" && resource === "login") result = await manager.login(distro, body.action, body);
      else if (resource === "conversations" && !id && req.method === "GET") result = await manager.list(distro, aiProvider(url.searchParams.get("provider") || "account"));
      else if (resource === "conversations" && !id && req.method === "POST") result = await manager.start(distro, body);
      else if (resource === "conversations" && id) {
        const chat = manager.chat(id);
        if (chat.distro !== distro) throw new Error("Conversation belongs to another WSL distribution");
        if (req.method === "GET" && action === "events") {
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "Connection": "keep-alive", "X-Accel-Buffering": "no" }); res.flushHeaders();
          const unsubscribe = manager.subscribe(id, value => { if (res.destroyed || res.writableEnded) return; if (res.writableLength > 2 * 1024 * 1024) { res.destroy(); return; } res.write(`id: ${value.version}\ndata: ${JSON.stringify(value)}\n\n`); });
          const timer = setInterval(() => { if (!res.destroyed) res.write(": keepalive\n\n"); }, 15000);
          res.on("close", () => { clearInterval(timer); unsubscribe(); }); return true;
        }
        if (req.method === "GET" && !action) result = manager.snapshot(chat);
        else if (req.method === "POST" && action === "turn") result = await manager.turn(id, body);
        else if (req.method === "POST" && action === "stop") result = await manager.stop(id);
        else if (req.method === "POST" && action === "approval") result = await manager.decide(id, body);
        else throw new Error("Unknown assistant action");
      } else throw new Error("Unknown assistant action");
      json(res, 200, result);
    } catch (error) { json(res, 400, { error: safeError(error) }); }
    return true;
  };
}
