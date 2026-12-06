import { readFileSync, writeFileSync, renameSync } from "node:fs";
import path from "node:path";
import { isLanguage, translate } from "../shared/i18n.mjs";

export function createLanguageHost({ userData, ipcMain, window, onChange }) {
  const file = path.join(userData, "language.json");
  let language = "zh-CN";
  try { const saved = JSON.parse(readFileSync(file, "utf8")); if (isLanguage(saved.language)) language = saved.language; } catch { /* Defaults also recover corrupt preferences. */ }
  const validate = event => {
    const contents = window()?.webContents;
    if (!contents || event.sender !== contents || event.senderFrame !== contents.mainFrame) throw new Error("Only the main Solara window may change its language");
  };
  ipcMain.handle("solara:language-get", event => { validate(event); return language; });
  ipcMain.handle("solara:language-set", (event, next) => {
    validate(event);
    if (!isLanguage(next)) throw new Error("Unsupported interface language");
    writeFileSync(file + ".tmp", JSON.stringify({ language: next }), { mode: 0o600 });
    renameSync(file + ".tmp", file);
    language = next;
    onChange?.();
    window()?.webContents.send("solara:language-changed", language);
  });
  return { getLanguage: () => language, t: (source, values) => translate(language, source, values) };
}
