import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createLanguageHost } from "./language.mjs";

test("desktop language is persisted, shared with native UI, and restricted to the main frame", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "solara-language-test-"));
  try {
    const handlers = new Map(), notifications = [];
    let changes = 0;
    const contents = { mainFrame: {}, send: (...value) => notifications.push(value) };
    const allowed = { sender: contents, senderFrame: contents.mainFrame };
    const make = () => createLanguageHost({ userData: directory, ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, window: () => ({ webContents: contents }), onChange: () => changes++ });
    let host = make();
    assert.equal(host.getLanguage(), "zh-CN");
    assert.equal(host.t("Quit application"), "退出软件");
    assert.throws(() => handlers.get("solara:language-set")({ sender: {}, senderFrame: {} }, "en"), /main Solara window/);
    assert.throws(() => handlers.get("solara:language-set")({ sender: contents, senderFrame: {} }, "en"), /main Solara window/);
    assert.throws(() => handlers.get("solara:language-set")(allowed, "../en"), /Unsupported/);
    handlers.get("solara:language-set")(allowed, "en");
    assert.equal(host.t("Quit application"), "Quit application");
    assert.equal(changes, 1);
    assert.deepEqual(notifications, [["solara:language-changed", "en"]]);
    assert.deepEqual(JSON.parse(readFileSync(path.join(directory, "language.json"), "utf8")), { language: "en" });
    host = make();
    assert.equal(host.getLanguage(), "en");
    assert.equal(handlers.get("solara:language-get")(allowed), "en");
    writeFileSync(path.join(directory, "language.json"), "invalid JSON");
    assert.equal(make().getLanguage(), "zh-CN");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
