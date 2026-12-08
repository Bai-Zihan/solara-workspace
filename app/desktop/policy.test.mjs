import assert from "node:assert/strict";
import test from "node:test";
import { desktopPort, isFileDownload, isInternalUrl, isAppDisplayUrl, isSolaraBridge, windowBounds } from "./policy.mjs";

const base = "http://127.0.0.1:4173";

test("only the capability-scoped local application display endpoint accepts WebSockets", () => {
  const url = "ws://127.0.0.1:4173/api/desktop-apps/sessions/48b4ec0a-3d74-4d43-a8b2-6b252f487e60/display?token=" + "a".repeat(48);
  assert.equal(isAppDisplayUrl(url, base), true);
  for (const value of [url.replace(":4173", ":4174"), url.replace("127.0.0.1", "evil.invalid"), url.replace("/display", "/anything"), url + "&extra=true", url.replace(/a{48}$/, "bad"), url.replace("ws:", "wss:")]) assert.equal(isAppDisplayUrl(value, base), false);
});

test("desktop uses a validated loopback port", () => {
  assert.equal(desktopPort(), 4173);
  for (const value of ["0", "443", "65536", "4173/path", "NaN"]) assert.throws(() => desktopPort(value));
});

test("desktop navigation rejects external pages, credentials and active schemes", () => {
  assert.ok(isInternalUrl(base + "/api/files/content?path=test", base));
  for (const value of ["https://example.com", "http://127.0.0.1:4174", "http://127.0.0.1.evil:4173", "http://user@127.0.0.1:4173", "javascript:alert(1)", "file:///C:/Windows", "data:text/html,test"]) assert.equal(isInternalUrl(value, base), false);
});

test("only explicit original-file downloads enter the native save dialog", () => {
  assert.ok(isFileDownload(base + "/api/files/content?download=1&path=test", base));
  for (const value of [base + "/api/status?download=1", base + "/api/files/content", "https://example.com/api/files/content?download=1"]) assert.equal(isFileDownload(value, base), false);
});

test("a foreign listener is not accepted as the Solara backend", () => {
  assert.ok(isSolaraBridge({ app: "solara-workspace", protocol: 1, pid: 10 }));
  for (const value of [null, {}, { app: "other", protocol: 1, pid: 10 }, { app: "solara-workspace", protocol: 2, pid: 10 }]) assert.equal(isSolaraBridge(value), false);
});

test("saved windows stay visible after changing monitors", () => {
  const area = { x: -1280, y: 0, width: 1280, height: 720 };
  assert.deepEqual(windowBounds({ x: 3000, y: -999, width: 2400, height: 1400 }, area), { x: -1280, y: 0, width: 1280, height: 720 });
  assert.deepEqual(windowBounds(null, { x: 0, y: 0, width: 800, height: 600 }), { x: 0, y: 0, width: 800, height: 600 });
});
