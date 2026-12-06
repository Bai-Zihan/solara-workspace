import assert from "node:assert/strict";
import test from "node:test";
import { createCachedLoader } from "./cache.mjs";

test("concurrent callers share one query and reuse its result", async () => {
  let calls = 0;
  const load = createCachedLoader(async () => ({ calls: ++calls }), 60_000);
  const [first, second] = await Promise.all([load(), load()]);
  assert.equal(first, second);
  assert.equal(await load(), first);
  assert.equal(calls, 1);
});

test("failed queries can be retried", async () => {
  let calls = 0;
  const load = createCachedLoader(async () => {
    if (++calls === 1) throw new Error("offline");
    return "connected";
  }, 60_000);
  await assert.rejects(load(), /offline/);
  assert.equal(await load(), "connected");
});

test("expired entries are reloaded", async () => {
  let calls = 0;
  const load = createCachedLoader(() => ++calls, 0);
  assert.equal(await load(), 1);
  assert.equal(await load(), 2);
});

test("an invalidated in-flight query cannot overwrite a newer result", async () => {
  let resolveOld;
  let calls = 0;
  const load = createCachedLoader(() => ++calls === 1
    ? new Promise((resolve) => { resolveOld = resolve; })
    : "new", 60_000);
  const oldRequest = load();
  await Promise.resolve();
  load.invalidate();
  assert.equal(await load(), "new");
  resolveOld("old");
  assert.equal(await oldRequest, "old");
  assert.equal(await load(), "new");
  assert.equal(calls, 2);
});
