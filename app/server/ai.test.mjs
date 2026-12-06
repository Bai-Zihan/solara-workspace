import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { AiManager, approvalResult, validateApiCredential } from "./ai.mjs";
import { officialLoginUrl, publicAiError } from "./ai-policy.mjs";
import { providerHost } from "./codex-rpc.mjs";

class FakeRpc extends EventEmitter {
  calls = []; responses = []; frames = [];
  async call(method, params) {
    this.calls.push({ method, params });
    if (method === "initialize") return {};
    if (method === "account/read") return { account: { type: "chatgpt", email: "test@example.invalid", planType: "test" } };
    if (method === "model/list") return { data: [{ model: "test-model", displayName: "Test", isDefault: true }] };
    if (method === "thread/start" || method === "thread/resume") return { thread: { id: "test-thread", cwd: "/home/test/project" } };
    if (method === "thread/read") return { thread: { id: "test-thread", cwd: "/home/test/project", turns: [] } };
    if (method === "thread/list") return { data: [] };
    if (method === "turn/start") return { turn: { id: "test-turn" } };
    return {};
  }
  notify() {}
  respond(id, result) { this.responses.push({ id, result }); }
  send(frame) { this.frames.push(frame); }
  close() {}
}
async function fixture(t, mode = "read") {
  const rpc = new FakeRpc(), manager = new AiManager({ makeClient: async () => rpc }); t.after(() => manager.dispose());
  const chat = await manager.start("Ubuntu", { provider: "account", path: "/home/test/project", mode, consent: true });
  return { manager, rpc, chat, client: await manager.client("Ubuntu", "account") };
}

test("API credential validation only accepts known providers and safe model names", () => {
  assert.equal(validateApiCredential({ provider: "deepseek", apiKey: "test-not-a-real-key", model: "deepseek-flash" }).provider, "deepseek");
  for (const input of [{ provider: "other" }, { provider: "account", apiKey: "test-test" }, { provider: "openai", apiKey: "short" }, { provider: "openai", apiKey: "test-key\nsecret" }, { provider: "deepseek", apiKey: "test-key-ok", model: "name; shell" }]) assert.throws(() => validateApiCredential(input));
});
test("official authorization URLs and model-network destinations are bounded", () => {
  assert.ok(officialLoginUrl("https://auth.openai.com/codex/device"));
  for (const value of ["http://auth.openai.com", "https://auth.openai.com.evil.test", "https://user@chatgpt.com", "file:///test"]) assert.equal(officialLoginUrl(value), false);
  assert.ok(providerHost("api.deepseek.com")); assert.ok(providerHost("auth.openai.com"));
  for (const host of ["evilopenai.com", "api.openai.com.evil.test", "127.0.0.1", "localhost"]) assert.equal(providerHost(host), false);
});
test("unsupported-region errors are not misreported as missing API credentials", () => {
  const result = publicAiError({ message: '{"error":{"code":"unsupported_country_region_territory"}}' });
  assert.match(result, /当前地区/); assert.match(result, /不是缺少 API Key/);
  assert.equal(publicAiError("Bearer sensitive-token sk-example-secret").includes("sensitive-token"), false);
});
test("API keys never appear in public status and are not a mock planner fallback", async t => {
  const manager = new AiManager({ makeClient: async () => new FakeRpc() }); t.after(() => manager.dispose());
  assert.equal((await manager.status("Ubuntu", "deepseek")).configured, false);
  manager.configure({ provider: "deepseek", apiKey: "test-credential-not-real", model: "deepseek-flash" });
  const status = await manager.status("Ubuntu", "deepseek");
  assert.equal(status.configured, true); assert.equal(JSON.stringify(status).includes("test-credential"), false);
  manager.configure({ provider: "deepseek", clear: true });
  assert.equal((await manager.status("Ubuntu", "deepseek")).configured, false);
});
test("project sharing consent is required before starting a Codex conversation", async () => {
  const manager = new AiManager({ makeClient: async () => { throw Error("Must not start"); } });
  await assert.rejects(manager.start("Ubuntu", { provider: "account", path: "/home/test/project" }), /Confirm/);
});
test("read-only mode rejects command escalation and file approvals", async t => {
  const { manager, rpc, client, chat } = await fixture(t);
  for (const method of ["item/commandExecution/requestApproval", "item/fileChange/requestApproval"]) manager.request(client, { id: method, method, params: { threadId: chat.id, command: "touch data" } });
  assert.deepEqual(rpc.responses.map(value => value.result.decision), ["decline", "decline"]);
  assert.equal(manager.snapshot(manager.chat(chat.id)).approvals.length, 0);
});
test("write-mode approvals are explicit, single-use and do not persist rules", async t => {
  const { manager, rpc, client, chat } = await fixture(t, "write");
  manager.request(client, { id: 5, method: "item/commandExecution/requestApproval", params: { threadId: chat.id, command: "npm test", cwd: chat.cwd, reason: "Verify" } });
  const approval = manager.snapshot(manager.chat(chat.id)).approvals[0];
  assert.equal(approval.nativeId, undefined);
  await manager.decide(chat.id, { approvalId: approval.id, accept: true });
  assert.deepEqual(rpc.responses.at(-1), { id: 5, result: { decision: "accept" } });
  await assert.rejects(manager.decide(chat.id, { approvalId: approval.id, accept: true }), /no longer/);
  assert.throws(() => approvalResult("unknown", true));
});
test("unsupported permission requests fail closed and secret questions are not collected", async t => {
  const { manager, rpc, client, chat } = await fixture(t, "write");
  manager.request(client, { id: 1, method: "item/permissions/requestApproval", params: { threadId: chat.id } });
  assert.equal(rpc.frames.at(-1).message.error.code, -32601);
  manager.request(client, { id: 2, method: "item/tool/requestUserInput", params: { threadId: chat.id, questions: [{ id: "key", isSecret: true }] } });
  assert.deepEqual(rpc.responses.at(-1).result, { answers: {} });
});
test("streamed outputs and diffs are separate from private reasoning", async t => {
  const { manager, client, chat } = await fixture(t);
  manager.notification(client, { method: "item/agentMessage/delta", params: { threadId: chat.id, itemId: "reply", delta: "Hello" } });
  manager.notification(client, { method: "item/agentMessage/delta", params: { threadId: chat.id, itemId: "reply", delta: " WSL" } });
  manager.notification(client, { method: "item/reasoning/textDelta", params: { threadId: chat.id, itemId: "reason", delta: "private reasoning" } });
  manager.notification(client, { method: "turn/diff/updated", params: { threadId: chat.id, diff: "+test" } });
  const snapshot = manager.snapshot(manager.chat(chat.id));
  assert.equal(snapshot.items[0].text, "Hello WSL"); assert.equal(snapshot.diff, "+test");
  assert.equal(JSON.stringify(snapshot).includes("private reasoning"), false);
});
test("a fast completed turn is not overwritten as still running by its RPC response", async t => {
  const { manager, rpc, client, chat } = await fixture(t);
  const original = rpc.call.bind(rpc);
  rpc.call = async (method, params) => { if (method === "turn/start") manager.notification(client, { method: "turn/completed", params: { threadId: chat.id, turn: { status: "completed" } } }); return original(method, params); };
  await manager.turn(chat.id, { text: "Hello" });
  assert.equal(manager.chat(chat.id).state, "idle");
});
test("stop interrupts the selected turn and rejects pending approvals", async t => {
  const { manager, rpc, client, chat } = await fixture(t, "write");
  await manager.turn(chat.id, { text: "Inspect project" });
  manager.request(client, { id: 7, method: "item/commandExecution/requestApproval", params: { threadId: chat.id, command: "npm test" } });
  await manager.stop(chat.id);
  assert.equal(manager.chat(chat.id).state, "interrupted");
  assert.equal(rpc.responses.at(-1).result.decision, "decline");
  assert.ok(rpc.calls.some(value => value.method === "turn/interrupt" && value.params.threadId === chat.id));
});
test("a completion immediately following an approval leaves the conversation idle", async t => {
  const { manager, rpc, client, chat } = await fixture(t, "write");
  manager.request(client, { id: 9, method: "item/commandExecution/requestApproval", params: { threadId: chat.id, command: "npm test" } });
  const approval = manager.snapshot(manager.chat(chat.id)).approvals[0];
  rpc.respond = () => manager.notification(client, { method: "turn/completed", params: { threadId: chat.id, turn: { status: "completed" } } });
  await manager.decide(chat.id, { approvalId: approval.id, accept: false });
  assert.equal(manager.chat(chat.id).state, "idle");
});
