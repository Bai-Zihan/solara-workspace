import test from "node:test";
import assert from "node:assert/strict";
import { MAX_RECENT, MAX_WINDOWS, desktopSnapshot, readDesktopSnapshot, normalizeRecent, normalizeRecents, rememberRecent, normalizeWindows, normalizeLayouts, mergeWorkspaceWindows, normalizeDraft, draftKey } from "./work-state.mjs";

const file = (path, openedAt, distro = "Ubuntu") => ({ distro, path, openedAt, modifiedAt: 999999, sizeBytes: 5 });
const view = (id, path = "/home/user/code.py") => ({ id, kind: "feature", surface: "viewer", path, title: "code.py", x: 200, y: 70, width: 900, height: 600, layer: 10, minimized: false, maximized: false, distro: "Ubuntu" });

test("recent files reflect actual open order, deduplicate and remain distribution-specific", () => {
  let records = rememberRecent([], file("/home/user/old.py", 10));
  records = rememberRecent(records, file("/home/user/new.py", 20));
  records = rememberRecent(records, file("/home/user/old.py", 30));
  records = rememberRecent(records, file("/home/user/old.py", 40, "Debian"));
  assert.deepEqual(records.map(item => [item.distro, item.path, item.openedAt]), [["Debian", "/home/user/old.py", 40], ["Ubuntu", "/home/user/old.py", 30], ["Ubuntu", "/home/user/new.py", 20]]);
  assert.equal(normalizeRecent(file("relative/file.py", 1)), null);
  assert.equal(normalizeRecents(Array.from({ length: 400 }, (_, i) => file(`/home/user/${i}`, i + 1))).length, MAX_RECENT);
});

test("window snapshots retain paths, layouts and session references but never executable inputs", () => {
  const source = { ...view("viewer-1"), dirty: true, incomingCommand: { command: "rm important" }, incomingPlan: { command: "sudo run" }, assistantRequest: { prompt: "private draft" } };
  const snapshot = desktopSnapshot([source, { ...view("terminal-1"), kind: "terminal", terminalSessionId: "session-1", terminalCwd: "/home/user/project", tab: "terminal" }]);
  assert.equal(snapshot.windows[0].path, source.path);
  for (const item of snapshot.windows) for (const key of ["dirty", "incomingCommand", "incomingPlan", "assistantRequest"]) assert.ok(!Object.hasOwn(item, key));
  assert.equal(snapshot.windows[1].terminalCwd, "/home/user/project");
  assert.equal(snapshot.windows[1].terminalSessionId, "session-1");
  assert.deepEqual(readDesktopSnapshot(snapshot), snapshot);
  assert.equal(readDesktopSnapshot({ version: 99, windows: [] }), null);
});

test("native application passwords and display capabilities never enter saved desktops or workspaces", () => {
  const native = { ...view("application-1"), surface: "application", application: { id: "private-session", password: "private-password", token: "private-capability" } };
  const snapshot = desktopSnapshot([view("viewer-1"), native]);
  assert.equal(snapshot.windows.length, 1);
  assert.doesNotMatch(JSON.stringify(snapshot), /private-session|private-password|private-capability/);
  assert.equal(mergeWorkspaceWindows([native], [], {}).length, 1);
});

test("corrupt and oversized snapshots cannot create arbitrary windows or hide their controls", () => {
  const items = [null, { ...view("viewer-1"), x: 99999, y: 99999, width: 99999, height: 99999 }, view("viewer-1"), { ...view("bad-1"), surface: "unknown" }, view("bad-2", "../../private")];
  const result = normalizeWindows(items, { width: 650, height: 800 });
  assert.equal(result.length, 1); assert.ok(result[0].x + result[0].width <= 650); assert.ok(result[0].y < 800);
  assert.equal(normalizeWindows(Array.from({ length: 100 }, (_, i) => view(`viewer-${i}`))).length, MAX_WINDOWS);
  assert.equal(normalizeLayouts([{ id: "layout-1", name: "中文 / name", distro: "Ubuntu", createdAt: 1, windows: [view("viewer-1")] }])[0].name, "中文 / name");
});

test("restoring a saved layout preserves existing drafts, assistants and live terminal identity", () => {
  const current = [{ ...view("viewer-1"), dirty: true, privateBuffer: "unsaved" }, { ...view("terminal-1"), kind: "terminal", terminalSessionId: "live-1", incomingCommand: { id: "handled", command: "echo already handled" } }, { ...view("assistant-1"), surface: "assistant", privateBuffer: "AI draft" }];
  const saved = [{ ...view("viewer-2"), x: 20 }, { ...view("terminal-1"), kind: "terminal", terminalSessionId: "stale-1" }, { ...view("files-1", "/home/user/project"), surface: "files" }];
  const result = mergeWorkspaceWindows(current, saved, { distro: "Ubuntu" }, () => "new-1");
  assert.equal(result.length, 4); assert.equal(result[0].privateBuffer, "unsaved"); assert.equal(result[0].x, 20);
  assert.equal(result[1].terminalSessionId, "live-1"); assert.equal(result[2].privateBuffer, "AI draft");
  assert.equal(result[3].path, "/home/user/project"); assert.ok(!Object.hasOwn(result[3], "incomingCommand"));
});

test("draft validation enforces UTF-8 limits, correct location and bounded caret data", () => {
  const draft = { version: 1, distro: "Ubuntu", path: "/home/user/中文.py", baseVersion: "base-v1", text: "print('你好')", updatedAt: 1, anchor: 999, head: -1 };
  assert.equal(normalizeDraft(draft).anchor, draft.text.length);
  assert.equal(normalizeDraft(draft).head, 0);
  for (const change of [{ path: "/home/../private" }, { text: "x\0" }, { text: "你".repeat(400000) }, { baseVersion: "" }]) assert.equal(normalizeDraft({ ...draft, ...change }), null);
  assert.notEqual(draftKey("Ubuntu", "/a"), draftKey("Debian", "/a"));
  assert.throws(() => draftKey("Ubuntu", "../../other"), /Invalid/);
});
