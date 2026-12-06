import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { draftKey, MAX_DRAFT_BYTES, MAX_DRAFTS, MAX_DRAFT_TOTAL, normalizeDraft } from "../shared/work-state.mjs";

export function createDraftHost({ userData, ipcMain, window }) {
  const directory = path.join(userData, "editor-drafts");
  let sizes;
  function validate(event) {
    const contents = window()?.webContents;
    if (!contents || event.sender !== contents || event.senderFrame !== contents.mainFrame) throw new Error("Only the main Solara window may access recovery drafts");
  }
  function prepare() {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const info = lstatSync(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Recovery draft storage is unavailable");
    if (sizes) return;
    sizes = new Map();
    for (const name of readdirSync(directory)) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      const stat = lstatSync(path.join(directory, name));
      if (stat.isFile() && !stat.isSymbolicLink()) sizes.set(name, stat.size);
    }
  }
  function filename(input) {
    return createHash("sha256").update(draftKey(input?.distro, input?.path)).digest("hex") + ".json";
  }
  function checkRegular(target) {
    if (existsSync(target)) {
      const info = lstatSync(target);
      if (!info.isFile() || info.isSymbolicLink()) throw new Error("Recovery draft storage is unavailable");
      return info;
    }
    return null;
  }
  function get(input) {
    const name = filename(input);
    prepare();
    const target = path.join(directory, name), info = checkRegular(target);
    if (!info) return null;
    if (info.size > MAX_DRAFT_BYTES * 7) throw new Error("Could not read the recovery draft");
    let record;
    try { record = normalizeDraft(JSON.parse(readFileSync(target, "utf8"))); }
    catch { throw new Error("Could not read the recovery draft"); }
    if (!record || record.distro !== input.distro || record.path !== input.path) throw new Error("Could not read the recovery draft");
    return record;
  }
  function put(input) {
    const record = normalizeDraft(input);
    if (!record) throw new Error("Invalid recovery draft");
    const name = filename(record);
    prepare();
    const target = path.join(directory, name);
    checkRegular(target);
    const json = JSON.stringify(record), length = Buffer.byteLength(json);
    const total = [...sizes.values()].reduce((sum, size) => sum + size, 0) - (sizes.get(name) || 0) + length;
    if ((!sizes.has(name) && sizes.size >= MAX_DRAFTS) || total > MAX_DRAFT_TOTAL) throw new Error("Recovery draft storage is full. Save or discard older drafts.");
    const temporary = path.join(directory, `draft-${randomUUID()}.tmp`);
    try {
      writeFileSync(temporary, json, { flag: "wx", mode: 0o600, flush: true });
      renameSync(temporary, target);
      sizes.set(name, length);
    } finally { if (existsSync(temporary)) unlinkSync(temporary); }
  }
  function remove(input) {
    const name = filename(input);
    prepare();
    const target = path.join(directory, name);
    if (checkRegular(target)) unlinkSync(target);
    sizes.delete(name);
  }
  ipcMain.handle("solara:draft-get", (event, input) => { validate(event); return get(input); });
  ipcMain.handle("solara:draft-put", (event, input) => { validate(event); put(input); });
  ipcMain.handle("solara:draft-remove", (event, input) => { validate(event); remove(input); });
  ipcMain.on("solara:draft-flush", (event, changes) => {
    try {
      validate(event);
      if (!Array.isArray(changes) || changes.length > MAX_DRAFTS || changes.some(item => !item || !filename(item) || item.draft !== null && (!normalizeDraft(item.draft) || item.draft.distro !== item.distro || item.draft.path !== item.path))) throw new Error("Invalid recovery draft batch");
      for (const change of changes) change.draft === null ? remove(change) : put(change.draft);
      event.returnValue = { ok: true };
    } catch (error) { event.returnValue = { ok: false, error: error.message }; }
  });
}
