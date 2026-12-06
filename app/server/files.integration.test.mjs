import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import path from "node:path";
import test from "node:test";
import { callLinuxHelper } from "./runtime.mjs";
import { createFilesRouter } from "./files.mjs";

test("real Linux file operations, Trash and editor are isolated and guarded", { skip: process.env.SOLARA_TEST_WSL !== "1", timeout: 60000 }, async () => {
  const source = readFileSync(new URL("./linux_files_test.py", import.meta.url), "utf8");
  const filesSource = readFileSync(new URL("./linux_files.py", import.meta.url), "utf8");
  const result = await callLinuxHelper(process.env.SOLARA_TEST_DISTRO || "Ubuntu", "test", { filesSource }, source, { timeoutMs: 55000 });
  assert.equal(result.passed, true, result.output);
  assert.equal(result.tests, 10);
});

test("real Linux file HTTP streaming supports ranges, HEAD, ETag and safe content types", { skip: process.env.SOLARA_TEST_WSL !== "1", timeout: 60000 }, async t => {
  const parent = path.resolve("work");
  const root = path.join(parent, "files-http-test-" + randomUUID());
  await mkdir(root, { recursive: true });
  t.after(async () => {
    if (!path.resolve(root).startsWith(parent + path.sep)) throw new Error("Unsafe test cleanup");
    await rm(root, { recursive: true, force: true });
  });
  const linuxHome = root.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_, drive) => `/mnt/${drive.toLowerCase()}`);
  await writeFile(path.join(root, "clip.mp4"), Buffer.from("0123456789"));
  await writeFile(path.join(root, "page.html"), "<script>throw Error('never execute')</script>");
  const json = (res, status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const router = createFilesRouter({ getDistro: async () => process.env.SOLARA_TEST_DISTRO || "Ubuntu", readBody: async req => { let text = ""; for await (const chunk of req) text += chunk; return text; }, json, testHome: linuxHome });
  const server = createServer((req, res) => { void router(req, res, new URL(req.url, "http://localhost")); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const url = name => `${base}/api/files/content?path=${encodeURIComponent(linuxHome + "/" + name)}`;
  const whole = await fetch(url("clip.mp4"));
  assert.equal(whole.status, 200);
  assert.equal(await whole.text(), "0123456789");
  assert.equal(whole.headers.get("content-type"), "video/mp4");
  const partial = await fetch(url("clip.mp4"), { headers: { Range: "bytes=2-5" } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get("content-range"), "bytes 2-5/10");
  assert.equal(await partial.text(), "2345");
  const suffix = await fetch(url("clip.mp4"), { headers: { Range: "bytes=-3" } });
  assert.equal(await suffix.text(), "789");
  const invalid = await fetch(url("clip.mp4"), { headers: { Range: "bytes=100-" } });
  assert.equal(invalid.status, 416);
  await invalid.arrayBuffer();
  const head = await fetch(url("clip.mp4"), { method: "HEAD" });
  assert.equal(head.headers.get("content-length"), "10");
  assert.equal(await head.text(), "");
  const cached = await fetch(url("clip.mp4"), { headers: { "If-None-Match": whole.headers.get("etag") } });
  assert.equal(cached.status, 304);
  const html = await fetch(url("page.html"));
  assert.equal(html.headers.get("content-type"), "application/octet-stream");
  assert.match(html.headers.get("content-disposition"), /^attachment/);
  assert.match(html.headers.get("content-security-policy"), /sandbox/);
  await html.arrayBuffer();
  const listing = await (await fetch(base + "/api/files?path=~")).json();
  assert.equal(listing.entries.length, 2);
  // The client cannot override the server's home boundary.
  const attempt = await fetch(base + "/api/files/action", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "create-file", path: "/tmp", name: "forbidden", testHome: "/tmp" }) });
  assert.equal(attempt.status, 400);
});
