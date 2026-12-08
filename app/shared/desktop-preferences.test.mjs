import assert from "node:assert/strict";
import test from "node:test";
import { normalizeShortcutSlots, placeShortcuts, moveShortcut } from "./desktop-layout.mjs";
import { NO_EXTENSION, fileExtension, normalizeFileExtension, normalizeFileOpening, fileOpener } from "./file-opening.mjs";

const ids = ["files", "terminal", "firefox", "vscode", "software", "containers", "settings", "trash"];

test("shortcuts fill each column from the top and keep explicit empty slots", () => {
  const slots = placeShortcuts(ids, {}, 3, 4);
  assert.deepEqual(slots.files, { column: 0, row: 0 });
  assert.deepEqual(slots.vscode, { column: 1, row: 0 });
  assert.deepEqual(slots.settings, { column: 2, row: 0 });
  const moved = moveShortcut(slots, "firefox", { column: 3, row: 2 });
  assert.deepEqual(placeShortcuts(ids, moved, 3, 4), moved);
  assert.deepEqual(moved.files, slots.files);
  assert.deepEqual(moved.vscode, slots.vscode);
});

test("moving onto another shortcut swaps only those two icons", () => {
  const slots = placeShortcuts(ids, {}, 4, 4);
  const moved = moveShortcut(slots, "firefox", slots.files);
  assert.deepEqual(moved.firefox, slots.files);
  assert.deepEqual(moved.files, slots.firefox);
  for (const id of ids.filter(id => !["files", "firefox"].includes(id))) assert.deepEqual(moved[id], slots[id]);
});

test("small displays relocate unavailable slots without corrupting the saved layout", () => {
  const saved = { files: { column: 7, row: 12 }, terminal: { column: 0, row: 0 }, firefox: { column: 0, row: 0 } };
  const small = placeShortcuts(ids, saved, 3, 3);
  assert.equal(new Set(Object.values(small).map(slot => JSON.stringify(slot))).size, ids.length);
  assert.ok(Object.values(small).every(slot => slot.column < 3 && slot.row < 3));
  assert.deepEqual(saved.files, { column: 7, row: 12 });
  assert.deepEqual(placeShortcuts(ids, saved, 15, 8).files, saved.files);
});

test("shortcut preferences ignore obsolete Home, unknown identities and malformed positions", () => {
  const slots = normalizeShortcutSlots({ version: 1, slots: { home: { column: 0, row: 0 }, files: { column: -1, row: 0 }, firefox: { column: 1.5, row: 2 }, vscode: { column: 3, row: 1 }, trash: { column: 64, row: 0 } } }, ids);
  assert.deepEqual(slots, { vscode: { column: 3, row: 1 } });
  assert.deepEqual(normalizeShortcutSlots({ version: 2, slots }, ids), {});
});

test("default openers distinguish real text files from media and never store commands", () => {
  const preferences = normalizeFileOpening({ version: 1, text: "vscode", extensions: { ".TXT": "ask", pdf: "linux", ".js": "sh -c anything", [NO_EXTENSION]: "builtin" } });
  assert.equal(fileOpener(preferences, "/home/demo/readme.txt", "text"), "ask");
  assert.equal(fileOpener(preferences, "/home/demo/main.py", "text"), "vscode");
  assert.equal(fileOpener(preferences, "/home/demo/huge.log", "large-text"), "vscode");
  assert.equal(fileOpener(preferences, "/home/demo/photo.png", "image"), "builtin");
  assert.equal(fileOpener(preferences, "/home/demo/report.pdf", "pdf"), "linux");
  assert.equal(preferences.extensions[".js"], undefined);
});

test("file associations use normalized bounded extensions rather than paths or arbitrary programs", () => {
  assert.equal(fileExtension("/home/demo/Project 中文/main.TS"), ".ts");
  assert.equal(fileExtension("/home/demo/.bashrc"), NO_EXTENSION);
  assert.equal(fileExtension("/home/demo/LICENSE"), NO_EXTENSION);
  assert.equal(normalizeFileExtension(" /tmp/file.txt "), null);
  assert.equal(normalizeFileExtension(".txt;echo"), null);
  assert.equal(normalizeFileExtension(".TXT"), ".txt");
  assert.deepEqual(normalizeFileOpening({ version: 1, text: "bash", extensions: [] }), { version: 1, text: "builtin", extensions: {} });
});
