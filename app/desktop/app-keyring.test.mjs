import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { ApplicationKeyringVault, createApplicationKeyringHost } from "./app-keyring.mjs";

function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), "solara-keyring-test-")), key = randomBytes(32);
  const crypto = { isEncryptionAvailable: () => true,
    encryptString(value) { const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv); const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), body]); },
    decryptString(value) { const cipher = createDecipheriv("aes-256-gcm", key, value.subarray(0, 12)); cipher.setAuthTag(value.subarray(12, 28)); return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString("utf8"); }
  };
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, filename: path.join(directory, "native-app-keys.bin"), crypto };
}

test("native application unlock keys are random, encrypted, distribution-specific and stable across process restarts", t => {
  const f = fixture(t), first = new ApplicationKeyringVault(f.filename, f.crypto).password("Ubuntu");
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(new ApplicationKeyringVault(f.filename, f.crypto).password("Ubuntu"), first);
  assert.notEqual(new ApplicationKeyringVault(f.filename, f.crypto).password("Debian"), first);
  const content = readFileSync(f.filename); assert.equal(content.includes(first), false); assert.equal(content.includes("Ubuntu"), false);
});

test("encryption failure, corrupt files and invalid requests never create plaintext or replace an existing key", t => {
  const f = fixture(t), vault = new ApplicationKeyringVault(f.filename, f.crypto);
  for (const value of ["", "Ubuntu\0bad", "x".repeat(121), null]) assert.throws(() => vault.password(value), /unavailable/);
  f.crypto.isEncryptionAvailable = () => false; assert.throws(() => vault.password("Ubuntu"), /unavailable/);
  f.crypto.isEncryptionAvailable = () => true;
  writeFileSync(f.filename, "corrupt ciphertext"); assert.throws(() => vault.password("Ubuntu"), /unavailable/);
  assert.equal(readFileSync(f.filename, "utf8"), "corrupt ciphertext");
});

test("unlock material is delivered only through the currently owned utility process, with no renderer IPC", t => {
  const f = fixture(t), sent = [], owner = { postMessage: value => sent.push(value) };
  const host = createApplicationKeyringHost({ userData: f.directory, safeStorage: f.crypto, bridge: () => owner });
  const message = { type: "native-keyring-request", id: randomUUID(), distro: "Ubuntu" };
  host.receive(message, { postMessage: () => { throw new Error("Foreign sender must not receive keys"); } });
  host.receive({ ...message, command: "unexpected" }, owner); assert.equal(sent.length, 0);
  host.receive(message, owner); assert.equal(sent.length, 1); assert.match(sent[0].password, /^[a-f0-9]{64}$/);
  assert.equal(sent[0].type, "native-keyring-result"); assert.equal(sent[0].id, message.id);
});
