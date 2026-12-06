import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";
import { CodexRpc } from "./codex-rpc.mjs";

function fixture(t) {
  const child = new EventEmitter(); child.stdin = new PassThrough(); child.stdout = new PassThrough();
  const rpc = new CodexRpc(child); t.after(() => rpc.close());
  const sent = []; child.stdin.on("data", data => sent.push(JSON.parse(data.toString())));
  return { child, rpc, sent };
}
test("Codex JSONL requests correlate responses across split stream frames", async t => {
  const { child, rpc, sent } = fixture(t), promise = rpc.call("account/read", {});
  const encoded = JSON.stringify({ kind: "rpc", message: { id: sent[0].message.id, result: { account: null } } }) + "\n";
  child.stdout.write(encoded.slice(0, 13)); child.stdout.write(encoded.slice(13));
  assert.deepEqual(await promise, { account: null });
});
test("Codex server requests are separate from notifications and require an explicit answer", t => {
  const { child, rpc, sent } = fixture(t), requests = [], notifications = [];
  rpc.on("request", value => requests.push(value)); rpc.on("notification", value => notifications.push(value));
  for (const value of [{ id: 5, method: "item/fileChange/requestApproval", params: {} }, { method: "turn/completed", params: {} }]) child.stdout.write(JSON.stringify({ kind: "rpc", message: value }) + "\n");
  assert.equal(requests.length, 1); assert.equal(notifications.length, 1); assert.equal(sent.length, 0);
  rpc.respond(5, { decision: "decline" }); assert.equal(sent[0].message.result.decision, "decline");
});
test("disconnect rejects in-flight Codex requests without leaking raw process diagnostics", async t => {
  const { child, rpc } = fixture(t), promise = rpc.call("initialize");
  child.emit("close"); await assert.rejects(promise, /disconnected/);
});
