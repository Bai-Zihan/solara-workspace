import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ApiVault } from "./ai-vault.mjs";

function cipher() {
  const key = randomBytes(32);
  return { isEncryptionAvailable: () => true,
    encryptString(value) { const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv); const data = Buffer.concat([cipher.update(value), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), data]); },
    decryptString(value) { const cipher = createDecipheriv("aes-256-gcm", key, value.subarray(0, 12)); cipher.setAuthTag(value.subarray(12, 28)); return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString(); }
  };
}
test("remembered API credentials are encrypted and isolated by provider", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "solara-vault-test-")); t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "credentials.bin"), vault = new ApiVault(file, cipher());
  vault.save({ provider: "openai", apiKey: "test-openai-not-real", model: "test-model" }, true);
  vault.save({ provider: "deepseek", apiKey: "test-deepseek-not-real", model: "deepseek-flash" }, true);
  assert.equal((await readFile(file)).includes(Buffer.from("test-openai-not-real")), false);
  assert.equal(vault.load().deepseek.model, "deepseek-flash");
  vault.save({ provider: "openai", clear: true }, false);
  assert.equal(vault.load().openai, undefined); assert.ok(vault.load().deepseek);
});
test("session-only keys are not written to disk and plaintext fallback is refused", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "solara-vault-test-")); t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "credentials.bin"), vault = new ApiVault(file, { isEncryptionAvailable: () => false });
  vault.save({ provider: "deepseek", apiKey: "test-only-not-real" }, false);
  assert.equal(existsSync(file), false);
  assert.throws(() => vault.save({ provider: "deepseek", apiKey: "test-only-not-real" }, true), /encryption/);
  assert.equal(existsSync(file), false);
});
