import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { packageMetadata, PUBLIC_ASSETS } from "./release-policy.mjs";
import { APP_VERSION } from "../shared/version.mjs";

const metadata = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
test("public metadata carries an exact version/commit but never a builder's source path", () => {
  const result = packageMetadata(metadata, { publicRelease: true, sourceRoot: "private-builder-directory", commit: "a".repeat(40) });
  assert.equal(result.version, APP_VERSION);
  assert.equal(result.license, "MIT");
  assert.equal(result.solaraSourceCommit, "a".repeat(40));
  assert.equal(result.solaraSourceRepository, "https://github.com/Bai-Zihan/solara-workspace");
  assert.equal("solaraSourcePath" in result, false);
  assert.equal(JSON.stringify(result).includes("private-builder-directory"), false);
  assert.throws(() => packageMetadata(metadata, { publicRelease: true, commit: "main" }), /exact source commit/);
});
test("local builds keep their existing source shortcut", () => {
  assert.equal(packageMetadata(metadata, { sourceRoot: "local-source" }).solaraSourcePath, "local-source");
});
test("production public assets are an explicit, original, inert SVG allowlist", async () => {
  assert.deepEqual(PUBLIC_ASSETS, ["solara-mark.svg", "solara-dusk.svg"]);
  for (const name of PUBLIC_ASSETS) {
    const svg = await readFile(new URL(`../public/${name}`, import.meta.url), "utf8");
    assert.match(svg, /<svg/);
    assert.doesNotMatch(svg, /<script|<foreignObject|<animate|(?:href|src)\s*=/i);
  }
  const config = await readFile(new URL("../vite.config.ts", import.meta.url), "utf8");
  assert.match(config, /publicDir: command === "serve" \? "public" : false/);
  assert.match(config, /for \(const name of PUBLIC_ASSETS\)/);
  const appearance = await readFile(new URL("../src/lib/appearance.ts", import.meta.url), "utf8");
  assert.match(appearance, /dataUrl: "\/solara-dusk.svg"/);
  assert.doesNotMatch(appearance, /solara-coast-loop|solara-wallpaper\.png/);
  assert.match(appearance, /export async function processWallpaper/);
  assert.match(appearance, /video\/mp4/);
});
test("runtime notices retain their upstream sources and checksums", async () => {
  const { createHash } = await import("node:crypto");
  const base = new URL("../server/bin/notices/", import.meta.url);
  const manifest = JSON.parse(await readFile(new URL("manifest.json", base), "utf8"));
  assert.ok(manifest.files.length >= 5);
  assert.deepEqual((await readdir(base)).filter(name => name !== "manifest.json").sort(), manifest.files.map(item => item.name).sort());
  for (const notice of manifest.files) {
    assert.match(notice.source, /^https:\/\//);
    assert.equal(createHash("sha256").update(await readFile(new URL(notice.name, base))).digest("hex"), notice.sha256);
  }
});
