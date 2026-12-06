import test from "node:test";
import assert from "node:assert/strict";
import { assertPackagingContext } from "./packaging-context.mjs";

test("a normal Windows packaging context is accepted", () => {
  assert.doesNotThrow(() => assertPackagingContext({ platform: "win32", run: () => ({ status: 0, stdout: "0\r\n" }) }));
});

test("AppContainer packaging is rejected before replacing an existing release", () => {
  assert.throws(() => assertPackagingContext({ platform: "win32", run: () => ({ status: 0, stdout: "1\r\n" }) }), /AppContainer.*existing release was not changed/s);
});

test("an unverifiable packaging context fails closed", () => {
  for (const result of [{ status: 1, stdout: "" }, { status: 0, stdout: "unexpected" }, { error: new Error("timeout"), status: null }]) {
    assert.throws(() => assertPackagingContext({ platform: "win32", run: () => result }), /Could not verify/);
  }
});

test("non-Windows hosts do not invoke a Windows token query", () => {
  assertPackagingContext({ platform: "linux", run: () => assert.fail("Windows inspection is not needed") });
});
