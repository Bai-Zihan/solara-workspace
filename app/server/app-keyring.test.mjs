import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { createApplicationKeyringClient } from "./app-keyring.mjs";

test("the bridge correlates private keyring replies, hides raw diagnostics and closes pending requests", async () => {
  const sent = [], parent = new EventEmitter(); parent.postMessage = value => sent.push(value);
  const client = createApplicationKeyringClient(parent);
  const first = client.password("Ubuntu"), second = client.password("Debian");
  parent.emit("message", { data: { type: "native-keyring-result", id: sent[1].id, password: "b".repeat(64) } }); assert.equal(await second, "b".repeat(64));
  const rejected = assert.rejects(first, error => !error.message.includes("private details") && error.message.includes("unavailable"));
  parent.emit("message", { data: { type: "native-keyring-result", id: sent[0].id, error: "private details" } }); await rejected;
  const closing = assert.rejects(client.password("Ubuntu"), /unavailable/); client.dispose(); await closing;
  assert.equal(parent.listenerCount("message"), 0);
});

test("standalone bridges do not read Windows credentials and unanswered requests have bounded lifetimes", async () => {
  const standalone = createApplicationKeyringClient(); assert.equal(await standalone.password("Ubuntu"), null); standalone.dispose();
  const parent = new EventEmitter(); parent.postMessage = () => {};
  const client = createApplicationKeyringClient(parent, { timeoutMs: 5 });
  await assert.rejects(client.password("Ubuntu"), /unavailable/); client.dispose();
});
