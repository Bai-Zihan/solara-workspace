import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { serveStaticFile } from "./static-files.mjs";

test("video streaming supports looping, seeking and cache validation", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "solara-static-"));
  await writeFile(path.join(root, "clip.mp4"), "0123456789");
  await writeFile(path.join(root, "index.html"), "<h1>Solara</h1>");
  const server = createServer((req, res) => serveStaticFile(req, res, root));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const full = await fetch(`${base}/clip.mp4`);
  assert.equal(full.headers.get("content-type"), "video/mp4");
  assert.equal(full.headers.get("content-length"), "10");
  assert.equal(await full.text(), "0123456789");
  const etag = full.headers.get("etag");

  for (const [range, expected, contentRange] of [
    ["bytes=2-5", "2345", "bytes 2-5/10"],
    ["bytes=7-", "789", "bytes 7-9/10"],
    ["bytes=-3", "789", "bytes 7-9/10"],
    ["bytes=8-999", "89", "bytes 8-9/10"]
  ]) {
    const response = await fetch(`${base}/clip.mp4`, { headers: { range } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("content-range"), contentRange);
    assert.equal(await response.text(), expected);
  }
  for (const range of ["bytes=10-", "bytes=8-3", "bytes=-0", "bytes=", "bytes=0-1,4-5"]) {
    const response = await fetch(`${base}/clip.mp4`, { headers: { range } });
    assert.equal(response.status, 416, range);
    assert.equal(response.headers.get("content-range"), "bytes */10");
    await response.text();
  }
  const head = await fetch(`${base}/clip.mp4`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "10");
  assert.equal(await head.text(), "");
  const cached = await fetch(`${base}/clip.mp4`, { headers: { "If-None-Match": etag } });
  assert.equal(cached.status, 304);
  const changed = await fetch(`${base}/clip.mp4`, { headers: { Range: "bytes=2-5", "If-Range": '"old"' } });
  assert.equal(changed.status, 200);
  assert.equal(await changed.text(), "0123456789");
  const missing = await fetch(`${base}/missing.mp4`);
  assert.equal(missing.status, 404);
  await missing.text();
  const route = await fetch(`${base}/workspace`);
  assert.equal(await route.text(), "<h1>Solara</h1>");
  const invalid = await fetch(`${base}/%ZZ`);
  assert.equal(invalid.status, 400);
  await invalid.text();
  const traversal = await fetch(`${base}/..%2fsecrets.txt`);
  assert.equal(traversal.status, 403);
  await traversal.text();
});
