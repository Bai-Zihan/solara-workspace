import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDraftHost } from "./drafts.mjs";

test("native drafts are private, bounded, atomic and recoverable across host restarts", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "solara-drafts-test-"));
  try {
    const handlers = new Map(), listeners = new Map();
    const contents = { mainFrame: {} }, allowed = { sender: contents, senderFrame: contents.mainFrame };
    const start = () => createDraftHost({ userData: directory, ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: (name, fn) => listeners.set(name, fn) }, window: () => ({ webContents: contents }) });
    const invoke = (name, input) => handlers.get("solara:draft-" + name)(allowed, input);
    const record = { version: 1, distro: "Ubuntu", path: "/home/user/中文/Settings.py", text: "print('original 原文')", baseVersion: "base-v1", updatedAt: 1, anchor: 4, head: 4, scrollTop: 0 };
    start(); assert.equal(invoke("get", record), null); invoke("put", record);
    assert.deepEqual(invoke("get", record), record);
    assert.equal(invoke("get", { ...record, distro: "Debian" }), null);
    start(); assert.deepEqual(invoke("get", record), record);
    const names = readdirSync(path.join(directory, "editor-drafts"));
    assert.equal(names.length, 1); assert.match(names[0], /^[a-f0-9]{64}\.json$/);
    assert.equal(JSON.parse(readFileSync(path.join(directory, "editor-drafts", names[0]), "utf8")).text, record.text);
    assert.throws(() => handlers.get("solara:draft-get")({ sender: {}, senderFrame: {} }, record), /main Solara window/);
    assert.throws(() => handlers.get("solara:draft-put")({ sender: contents, senderFrame: {} }, record), /main Solara window/);
    assert.throws(() => invoke("put", { ...record, text: "你".repeat(400000) }), /Invalid/);
    assert.throws(() => invoke("get", { ...record, path: "../../outside" }), /Invalid/);
    const event = { ...allowed };
    listeners.get("solara:draft-flush")(event, [{ distro: record.distro, path: record.path, draft: { ...record, text: "last keystroke", updatedAt: 2 } }]);
    assert.equal(event.returnValue.ok, true); assert.equal(invoke("get", record).text, "last keystroke");
    invoke("remove", record); assert.equal(invoke("get", record), null);
    assert.equal(readdirSync(path.join(directory, "editor-drafts")).length, 0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("malformed batches do not erase drafts and corrupt files are reported without crashing startup", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "solara-drafts-test-"));
  try {
    const handlers = new Map(), listeners = new Map(), contents = { mainFrame: {} };
    const allowed = { sender: contents, senderFrame: contents.mainFrame };
    createDraftHost({ userData: directory, ipcMain: { handle: (n, fn) => handlers.set(n, fn), on: (n, fn) => listeners.set(n, fn) }, window: () => ({ webContents: contents }) });
    const draft = { version: 1, distro: "Ubuntu", path: "/home/user/a.py", text: "safe", baseVersion: "v1", updatedAt: 1 };
    handlers.get("solara:draft-put")(allowed, draft);
    const event = { ...allowed };
    listeners.get("solara:draft-flush")(event, [{ distro: "Ubuntu", path: draft.path, draft: null }, { path: "bad", draft: {} }]);
    assert.equal(event.returnValue.ok, false);
    assert.equal(handlers.get("solara:draft-get")(allowed, draft).text, "safe");
    const folder = path.join(directory, "editor-drafts");
    writeFileSync(path.join(folder, readdirSync(folder)[0]), "broken JSON");
    assert.throws(() => handlers.get("solara:draft-get")(allowed, draft), /Could not read/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("draft count quota rejects a new file without evicting recoverable edits", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "solara-drafts-test-"));
  try {
    const handlers = new Map(), contents = { mainFrame: {} }, allowed = { sender: contents, senderFrame: contents.mainFrame };
    createDraftHost({ userData: directory, ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: () => {} }, window: () => ({ webContents: contents }) });
    const make = index => ({ version: 1, distro: "Ubuntu", path: `/home/user/file-${index}.txt`, baseVersion: "v1", text: `draft-${index}`, updatedAt: 1 });
    const put = value => handlers.get("solara:draft-put")(allowed, value);
    const get = value => handlers.get("solara:draft-get")(allowed, value);
    for (let index = 0; index < 32; index++) put(make(index));
    assert.throws(() => put(make(32)), /storage is full/);
    for (let index = 0; index < 32; index++) assert.equal(get(make(index)).text, `draft-${index}`);
    put({ ...make(0), text: "updated existing draft" });
    assert.equal(get(make(0)).text, "updated existing draft");
    handlers.get("solara:draft-remove")(allowed, make(1)); put(make(32));
    assert.equal(get(make(32)).text, "draft-32");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
