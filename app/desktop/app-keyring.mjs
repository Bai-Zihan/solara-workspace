import { createHash, randomBytes, randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

const failure = "Secure application sign-in storage is unavailable. Your existing data was not replaced.";
const validDistro = value => typeof value === "string" && value.length > 0 && value.length <= 120 && !/[\x00-\x1f]/.test(value);
const validPassword = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

export class ApplicationKeyringVault {
  constructor(filename, crypto) { this.filename = filename; this.crypto = crypto; }
  password(distro) {
    try {
      if (!validDistro(distro) || !this.crypto.isEncryptionAvailable()) throw new Error();
      let keys = {};
      let info;
      try { info = lstatSync(this.filename); } catch (error) { if (error.code !== "ENOENT") throw error; }
      if (info) {
        if (!info.isFile() || info.isSymbolicLink() || info.size > 32 * 1024) throw new Error();
        const saved = JSON.parse(this.crypto.decryptString(readFileSync(this.filename)));
        if (saved?.version !== 1 || !saved.keys || Array.isArray(saved.keys) || typeof saved.keys !== "object"
          || Object.entries(saved.keys).some(([key, value]) => !/^[a-f0-9]{64}$/.test(key) || !validPassword(value)) || Object.keys(saved.keys).length > 64) throw new Error();
        keys = saved.keys;
      }
      const id = createHash("sha256").update("vscode\0" + distro).digest("hex");
      if (keys[id]) return keys[id];
      if (Object.keys(keys).length >= 64) throw new Error();
      const password = randomBytes(32).toString("hex");
      const encrypted = this.crypto.encryptString(JSON.stringify({ version: 1, keys: { ...keys, [id]: password } }));
      const temporary = this.filename + "." + randomUUID() + ".tmp";
      let descriptor;
      try {
        descriptor = openSync(temporary, "wx", 0o600); writeFileSync(descriptor, encrypted); fsyncSync(descriptor); closeSync(descriptor); descriptor = undefined;
        renameSync(temporary, this.filename);
      } finally { if (descriptor !== undefined) closeSync(descriptor); if (existsSync(temporary)) unlinkSync(temporary); }
      return password;
    } catch { throw new Error(failure); }
  }
}

export function createApplicationKeyringHost({ userData, safeStorage, bridge }) {
  const vault = new ApplicationKeyringVault(path.join(userData, "native-app-keys.bin"), safeStorage);
  return {
    receive(message, sender) {
      if (sender !== bridge() || !sender || message?.type !== "native-keyring-request"
        || !/^[a-f0-9-]{36}$/.test(message.id || "") || !validDistro(message.distro)
        || Object.keys(message).some(key => !["type", "id", "distro"].includes(key))) return;
      let response;
      try { response = { type: "native-keyring-result", id: message.id, password: vault.password(message.distro) }; }
      catch { response = { type: "native-keyring-result", id: message.id, error: failure }; }
      try { sender.postMessage(response); } catch { /* The owning bridge already closed. */ }
    }
  };
}
