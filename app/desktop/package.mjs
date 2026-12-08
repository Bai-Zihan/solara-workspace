import { packager } from "@electron/packager";
import electron from "electron";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertPackagingContext } from "./packaging-context.mjs";
import { verifyRuntime } from "./codex-bundle.mjs";
import { packageMetadata } from "./release-policy.mjs";
import { auditPublicBundle } from "./audit-public-bundle.mjs";
import { copyWsRuntime } from "./ws-runtime.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
assertPackagingContext();
const publicRelease = process.argv.includes("--public");
const metadata = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
let commit;
let publicFiles;
if (publicRelease) {
  const git = args => {
    const result = spawnSync("git", args, { cwd: root, windowsHide: true, encoding: "utf8" });
    if (result.status !== 0) throw new Error("Could not verify release source with Git");
    return result.stdout.trim();
  };
  if (git(["status", "--porcelain"])) throw new Error("Public builds require a clean committed source tree");
  commit = git(["rev-parse", "HEAD"]);
  publicFiles = new Set(git(["ls-files", "-z", "--", "shared", "server", "desktop/assets"]).split("\0").filter(Boolean)
    .filter(name => !/\.test\.mjs$|_test\.py$|__pycache__/.test(name)));
}
await import("./prepare-notices.mjs");
const codexManifest = JSON.parse(await readFile(path.join(root, "server/bin/codex-manifest.json"), "utf8"));
if (!await verifyRuntime(path.join(root, "server/bin/runtime"), codexManifest)) throw new Error("Codex runtime is missing or invalid. Run npm run setup:codex before packaging.");
if (publicFiles) for (const file of codexManifest.files) publicFiles.add(`server/bin/runtime/${file.path}`);
const sourceFilter = source => {
  const relative = path.relative(root, source).replaceAll("\\", "/");
  if (/\.test\.mjs$|_test\.py$|__pycache__/.test(relative)) return false;
  return !publicFiles || publicFiles.has(relative) || [...publicFiles].some(name => name.startsWith(relative + "/"));
};
if (process.argv.includes("--reuse-icon")) {
  const png = await readFile(path.join(root, "desktop/assets/solara.png"));
  const ico = await readFile(path.join(root, "desktop/assets/solara.ico"));
  if (png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || ico.length < 22 || ico.readUInt16LE(0) !== 0 || ico.readUInt16LE(2) !== 1 || ico.readUInt16LE(4) < 1) throw new Error("Existing desktop icons are invalid");
} else {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const icon = spawnSync(electron, [path.join(root, "desktop/generate-icon.cjs")], { cwd: root, env, windowsHide: true, stdio: "inherit" });
  if (icon.status !== 0) throw new Error("Could not generate the desktop icon");
}
const work = path.join(root, "work"); await mkdir(work, { recursive: true });
const staging = await mkdtemp(path.join(work, "desktop-stage-"));
const output = publicRelease ? path.join(work, `public-release-${metadata.version}`) : path.join(root, "release");
if (path.dirname(output) !== (publicRelease ? work : root) || path.dirname(staging) !== work) throw new Error("Unsafe packaging directory");
try {
  await writeFile(path.join(staging, "package.json"), JSON.stringify(packageMetadata(metadata, { publicRelease, sourceRoot: root, commit }), null, 2));
  await cp(path.join(root, publicRelease ? "work/public-dist" : "dist"), path.join(staging, "dist"), { recursive: true });
  await cp(path.join(root, "shared"), path.join(staging, "shared"), { recursive: true, filter: sourceFilter });
  await cp(path.join(root, "server"), path.join(staging, "server"), { recursive: true, filter: sourceFilter });
  await copyWsRuntime(root, staging);
  await mkdir(path.join(staging, "desktop"));
  for (const name of ["main.mjs", "preload.cjs", "policy.mjs", "ai-vault.mjs", "app-keyring.mjs", "language.mjs", "startup.mjs", "drafts.mjs", "editor-keys.mjs", "host-controls.mjs", "host-worker.ps1", "host-native.cs"]) await cp(path.join(root, "desktop", name), path.join(staging, "desktop", name));
  await cp(path.join(root, "desktop/assets"), path.join(staging, "desktop/assets"), { recursive: true, filter: sourceFilter });
  const outputs = await packager({
    dir: staging, out: output, name: "Solara", executableName: "Solara", platform: "win32", arch: "x64",
    electronZipDir: process.env.SOLARA_ELECTRON_ZIP_DIR,
    electronVersion: metadata.devDependencies.electron, overwrite: true, asar: false, prune: false,
    icon: path.join(root, "desktop/assets/solara.ico"), appVersion: metadata.version,
    win32metadata: { CompanyName: "Solara Workspace", FileDescription: "Solara WSL Desktop", ProductName: "Solara Workspace" }
  });
  if (publicRelease) {
    await cp(path.join(outputs[0], "LICENSE"), path.join(outputs[0], "LICENSE.electron.txt"));
    await cp(path.join(root, "../LICENSE"), path.join(outputs[0], "LICENSE"));
    await cp(path.join(root, "../docs/PORTABLE.md"), path.join(outputs[0], "README-PORTABLE.md"));
    await writeFile(path.join(outputs[0], "BUILD-INFO.json"), JSON.stringify({
      product: "Solara Workspace", version: metadata.version,
      sourceRepository: "https://github.com/Bai-Zihan/solara-workspace", sourceCommit: commit,
      platform: "win32", arch: "x64", electronVersion: metadata.devDependencies.electron,
      codexVersion: codexManifest.version, defaultWallpaper: "Solara Dusk (original SVG, MIT)", signed: false
    }, null, 2) + "\n");
    console.log("Public bundle audit:", await auditPublicBundle(outputs[0]));
  }
  console.log(`Desktop application: ${path.join(outputs[0], "Solara.exe")}`);
} finally {
  if (path.dirname(staging) === work && path.basename(staging).startsWith("desktop-stage-")) await rm(staging, { recursive: true, force: true });
}
