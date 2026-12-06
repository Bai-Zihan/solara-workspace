import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { officialLoginUrl, validateApiCredential } from "../server/ai-policy.mjs";

export class ApiVault {
  constructor(filename, crypto) { this.filename = filename; this.crypto = crypto; }
  load() {
    if (!existsSync(this.filename)) return {};
    if (!this.crypto.isEncryptionAvailable()) throw new Error("Windows credential encryption is unavailable");
    try {
      const entries = JSON.parse(this.crypto.decryptString(readFileSync(this.filename)));
      const values = {};
      for (const provider of ["openai", "deepseek"]) if (entries[provider]) values[provider] = validateApiCredential({ ...entries[provider], provider });
      return values;
    } catch { throw new Error("Cannot unlock saved API settings; re-enter the key in the login panel"); }
  }
  save(input, remember) {
    const value = validateApiCredential(input), entries = this.load();
    if (value.clear || !remember) delete entries[value.provider]; else entries[value.provider] = value;
    if (!Object.keys(entries).length) { if (existsSync(this.filename)) unlinkSync(this.filename); return; }
    if (!this.crypto.isEncryptionAvailable()) throw new Error("Windows credential encryption is unavailable; use this session only");
    writeFileSync(this.filename, this.crypto.encryptString(JSON.stringify(entries)), { mode: 0o600 });
  }
}

export function createNativeAiHost({ ipcMain, safeStorage, shell, userData, base, window, bridge }) {
  const vault = new ApiVault(path.join(userData, "ai-credentials.bin"), safeStorage);
  const pending = new Map();
  let saved = {};
  function trusted(event) {
    if (event.sender !== window()?.webContents || event.senderFrame !== event.sender.mainFrame || new URL(event.senderFrame.url).origin !== base) throw new Error("Untrusted assistant settings request");
  }
  function control(input) {
    const child = bridge();
    if (!child) return Promise.reject(new Error("API credentials require the desktop's own bridge; close the older bridge and reopen Solara"));
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("Assistant settings did not respond")); }, 15000);
      pending.set(id, { resolve, reject, timer });
      child.postMessage({ type: "ai-configure", id, input });
    });
  }
  ipcMain.handle("solara:ai-settings", event => { trusted(event); return { canRemember: safeStorage.isEncryptionAvailable(), saved: Object.keys(saved).map(provider => ({ provider, model: saved[provider].model })) }; });
  ipcMain.handle("solara:ai-configure", async (event, input) => {
    trusted(event);
    const value = validateApiCredential(input);
    if (input.remember && !safeStorage.isEncryptionAvailable()) throw new Error("Windows encryption is unavailable; choose session-only use");
    const result = await control(value);
    vault.save(value, input.remember === true); saved = vault.load();
    return result;
  });
  ipcMain.handle("solara:open-login", async (event, url) => { trusted(event); if (!officialLoginUrl(url)) throw new Error("Only the official Codex login page can be opened"); await shell.openExternal(url); return true; });
  return {
    receive(message) {
      if (message?.type !== "ai-configured" || !pending.has(message.id)) return;
      const entry = pending.get(message.id); pending.delete(message.id); clearTimeout(entry.timer);
      if (message.error) entry.reject(new Error(message.error)); else entry.resolve(message.result);
    },
    async restore() { saved = vault.load(); for (const value of Object.values(saved)) await control(value); }
  };
}
