import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { copyWsRuntime } from "./ws-runtime.mjs";

test("portable native display runtime contains only the pinned ws code and its license, without node_modules", async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "solara-ws-runtime-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = fileURLToPath(new URL("../", import.meta.url));
  const manifest = await copyWsRuntime(root, directory);
  assert.equal(manifest.version, JSON.parse(await readFile(path.join(root, "package.json"), "utf8")).dependencies.ws);
  for (const file of manifest.files) assert.equal(createHash("sha256").update(await readFile(path.join(directory, "server/vendor/ws", file.path))).digest("hex"), file.sha256);
  assert.ok(manifest.files.some(file => file.path === "LICENSE"));
  assert.equal((await readdir(directory)).includes("node_modules"), false);
  const module = await import(pathToFileURL(path.join(directory, "server/vendor/ws/wrapper.mjs")).href);
  assert.equal(typeof module.WebSocketServer, "function");
});
