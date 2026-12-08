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
test("production public assets explicitly allow original SVG backgrounds and unchanged attributed app icons", async () => {
  assert.deepEqual(PUBLIC_ASSETS, ["solara-mark.svg", "solara-dusk.svg", "app-icons/firefox.png", "app-icons/vscode.png", "app-icons/NOTICE.txt", "app-icons/manifest.json"]);
  for (const name of PUBLIC_ASSETS.filter(name => name.endsWith(".svg"))) {
    const svg = await readFile(new URL(`../public/${name}`, import.meta.url), "utf8");
    assert.match(svg, /<svg/);
    assert.doesNotMatch(svg, /<script|<foreignObject|<animate|(?:href|src)\s*=/i);
  }
  const { createHash } = await import("node:crypto");
  const manifest = JSON.parse(await readFile(new URL("../public/app-icons/manifest.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.icons.map(icon => icon.file).sort(), ["firefox.png", "vscode.png"]);
  for (const icon of manifest.icons) {
    const png = await readFile(new URL(`../public/app-icons/${icon.file}`, import.meta.url));
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(createHash("sha256").update(png).digest("hex"), icon.sha256);
    assert.match(icon.source, /^https:\/\/(?:raw\.githubusercontent\.com\/mozilla-firefox\/|code\.visualstudio\.com\/)/);
  }
  const notice = await readFile(new URL("../public/app-icons/NOTICE.txt", import.meta.url), "utf8");
  assert.match(notice, /Mozilla/); assert.match(notice, /Microsoft/); assert.match(notice, /not covered by Solara's MIT license/);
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
