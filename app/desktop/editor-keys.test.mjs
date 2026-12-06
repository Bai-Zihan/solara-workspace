import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createEditorKeyHost } from "./editor-keys.mjs";

test("Vim editor receives control shortcuts before native menus, without changing other inputs or fullscreen", () => {
  const ipc = new EventEmitter(), contents = new EventEmitter();
  contents.mainFrame = {}; contents.setIgnoreMenuShortcuts = value => { contents.ignored = value; };
  const host = createEditorKeyHost({ ipcMain: ipc, window: () => ({ webContents: contents }) }); host.attach(contents);
  const allowed = { sender: contents, senderFrame: contents.mainFrame };
  contents.emit("before-input-event", {}, { control: true }); assert.equal(contents.ignored, false);
  ipc.emit("solara:editor-focus", { sender: {}, senderFrame: {} }, true);
  contents.emit("before-input-event", {}, { control: true }); assert.equal(contents.ignored, false);
  ipc.emit("solara:editor-focus", allowed, true);
  contents.emit("before-input-event", {}, { control: true, key: "v" }); assert.equal(contents.ignored, true);
  contents.emit("before-input-event", {}, { control: false, key: "F11" }); assert.equal(contents.ignored, false);
  ipc.emit("solara:editor-focus", allowed, false); assert.equal(contents.ignored, false);
  ipc.emit("solara:editor-focus", allowed, "true"); contents.emit("before-input-event", {}, { control: true }); assert.equal(contents.ignored, false);
  ipc.emit("solara:editor-focus", allowed, true); contents.emit("dom-ready"); contents.emit("before-input-event", {}, { control: true }); assert.equal(contents.ignored, false);
});
