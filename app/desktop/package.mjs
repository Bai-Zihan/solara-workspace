import { packager } from "@electron/packager";
import electron from "electron";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertPackagingContext } from "./packaging-context.mjs";
import { verifyRuntime } from "./codex-bundle.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
assertPackagingContext();
await import("./prepare-notices.mjs");
const codexManifest = JSON.parse(await readFile(path.join(root, "server/bin/codex-manifest.json"), "utf8"));
if (!await verifyRuntime(path.join(root, "server/bin/runtime"), codexManifest)) throw new Error("Codex runtime is missing or invalid. Run npm run setup:codex before packaging.");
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
const output = path.resolve(root, "release");
if (path.dirname(output) !== root || path.dirname(staging) !== work) throw new Error("Unsafe packaging directory");
try {
  const metadata = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  await writeFile(path.join(staging, "package.json"), JSON.stringify({ name: metadata.name, productName: "Solara Workspace", version: metadata.version, description: metadata.description, main: metadata.main, type: "module", solaraSourcePath: root }, null, 2));
  await cp(path.join(root, "dist"), path.join(staging, "dist"), { recursive: true });
  await cp(path.join(root, "shared"), path.join(staging, "shared"), { recursive: true, filter: source => !source.endsWith(".test.mjs") });
  await cp(path.join(root, "server"), path.join(staging, "server"), { recursive: true, filter: source => !/\.test\.mjs$|_test\.py$|__pycache__/.test(source) });
  await mkdir(path.join(staging, "desktop"));
  for (const name of ["main.mjs", "preload.cjs", "policy.mjs", "ai-vault.mjs", "language.mjs", "startup.mjs", "drafts.mjs", "editor-keys.mjs"]) await cp(path.join(root, "desktop", name), path.join(staging, "desktop", name));
  await cp(path.join(root, "desktop/assets"), path.join(staging, "desktop/assets"), { recursive: true });
  const outputs = await packager({
    dir: staging, out: output, name: "Solara", executableName: "Solara", platform: "win32", arch: "x64",
    electronZipDir: process.env.SOLARA_ELECTRON_ZIP_DIR,
    electronVersion: metadata.devDependencies.electron, overwrite: true, asar: false, prune: false,
    icon: path.join(root, "desktop/assets/solara.ico"), appVersion: metadata.version,
    win32metadata: { CompanyName: "Solara Workspace", FileDescription: "Solara WSL Desktop", ProductName: "Solara Workspace" }
  });
  console.log(`Desktop application: ${path.join(outputs[0], "Solara.exe")}`);
} finally {
  if (path.dirname(staging) === work && path.basename(staging).startsWith("desktop-stage-")) await rm(staging, { recursive: true, force: true });
}
