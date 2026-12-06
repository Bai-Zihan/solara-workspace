import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { downloadArchive, prepareBundle, validateManifest, verifyArchive, verifyRuntime } from "./codex-bundle.mjs";

const names = ["bin/codex", "bin/codex-code-mode-host", "codex-path/rg", "codex-resources/bwrap", "codex-package.json"];
const sha = (value, algorithm = "sha256", encoding = "hex") => createHash(algorithm).update(value).digest(encoding);
const manifest = () => ({ version: "0.0.1", source: "https://registry.npmjs.org/@openai/codex/-/codex-0.0.1-linux-x64.tgz", integrity: "sha512-" + sha("fixture", "sha512", "base64"), files: names.map(name => ({ path: name, sha256: sha("fixture:" + name) })) });

test("runtime manifests reject foreign sources, missing checksums and unsafe paths", () => {
  const value = manifest(); assert.equal(validateManifest(value), value);
  for (const changes of [{ source: "https://example.test/codex.tgz" }, { integrity: "unverified" }, { files: [{ path: "../../outside", sha256: "a".repeat(64) }] }, { version: "latest" }]) assert.throws(() => validateManifest({ ...value, ...changes }), /Invalid pinned/);
});
test("invalid archive downloads cannot replace an existing archive or runtime", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "solara-bundle-test-")); t.after(() => rm(root, { recursive: true, force: true }));
  const archive = path.join(root, "codex.tgz"); await writeFile(archive, "preserved");
  await assert.rejects(downloadArchive(archive, manifest(), async () => new Response("tampered")), /checksum mismatch/);
  assert.equal(await readFile(archive, "utf8"), "preserved"); assert.deepEqual(await readdir(root), ["codex.tgz"]);
});
test("a clean checkout prepares a verified runtime once, repairs tampering and reuses verified files offline", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "solara-bundle-test-")); t.after(() => rm(root, { recursive: true, force: true }));
  const fixture = path.join(root, "fixture"), prefix = "package/vendor/x86_64-unknown-linux-musl", value = manifest();
  for (const name of names) { const file = path.join(fixture, prefix, name); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, "fixture:" + name); }
  const archive = path.join(root, "fixture.tgz");
  execFileSync(process.platform === "win32" ? "tar.exe" : "tar", ["-czf", archive, "-C", fixture, "package"], { windowsHide: true });
  const bytes = await readFile(archive); value.integrity = "sha512-" + sha(bytes, "sha512", "base64");
  await verifyArchive(archive, value); const app = path.join(root, "app"); let requests = 0;
  const options = { log: () => {}, fetchImpl: async url => { assert.equal(url, value.source); requests++; return new Response(bytes); } };
  await prepareBundle(app, value, options); assert.equal(requests, 1);
  const runtime = path.join(app, "server/bin/runtime"); assert.equal(await verifyRuntime(runtime, value), true);
  await prepareBundle(app, value, options); assert.equal(requests, 1);
  await writeFile(path.join(runtime, "bin/codex"), "tampered"); assert.equal(await verifyRuntime(runtime, value), false);
  await prepareBundle(app, value, options); assert.equal(requests, 1); assert.equal(await verifyRuntime(runtime, value), true);
  assert.deepEqual(await readdir(path.join(app, "server/bin")), ["runtime"]);
});
