import test from "node:test";
import assert from "node:assert/strict";
import { resolveStartupProxy } from "./startup.mjs";

test("desktop startup keeps a responding system proxy without changing its settings", async () => {
  let url;
  const value = await resolveStartupProxy(async target => { url = target; return "PROXY 127.0.0.1:7890"; });
  assert.equal(url, "https://chatgpt.com");
  assert.equal(value, "PROXY 127.0.0.1:7890");
});

test("failed or indefinitely pending AI proxy lookup cannot block desktop startup", async () => {
  const failures = [];
  assert.equal(await resolveStartupProxy(() => { throw new Error("Proxy unavailable"); }, { onFailure: error => failures.push(error.message) }), "DIRECT");
  assert.equal(await resolveStartupProxy(() => new Promise(() => {}), { timeoutMs: 10, onFailure: error => failures.push(error.message) }), "DIRECT");
  assert.deepEqual(failures, ["Proxy unavailable", "System proxy detection timed out"]);
});
