import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PUBLIC_ASSETS } from "./release-policy.mjs";
import { verifyRuntime } from "./codex-bundle.mjs";

export async function auditPublicBundle(directory) {
  const root = path.resolve(directory);
  const app = path.join(root, "resources/app");
  const metadata = JSON.parse(await readFile(path.join(app, "package.json"), "utf8"));
  const info = JSON.parse(await readFile(path.join(root, "BUILD-INFO.json"), "utf8"));
  if ("solaraSourcePath" in metadata || !/^[a-f0-9]{40}$/.test(metadata.solaraSourceCommit || "")) throw new Error("Invalid public source metadata");
  if (metadata.version !== info.version || metadata.solaraSourceCommit !== info.sourceCommit) throw new Error("Build identity does not match the application");
  for (const name of ["LICENSE", "README-PORTABLE.md", "LICENSE.electron.txt", "LICENSES.chromium.html"]) {
    if (!(await readFile(path.join(root, name))).length) throw new Error(`Missing public notice: ${name}`);
  }
  const manifest = JSON.parse(await readFile(path.join(app, "server/bin/codex-manifest.json"), "utf8"));
  const runtimeFiles = new Set(manifest.files.map(file => `server/bin/runtime/${file.path}`));
  if (!await verifyRuntime(path.join(app, "server/bin/runtime"), manifest)) throw new Error("Invalid bundled runtime");
  const noticeManifest = JSON.parse(await readFile(path.join(app, "server/bin/notices/manifest.json"), "utf8"));
  const { createHash } = await import("node:crypto");
  const wsManifest = JSON.parse(await readFile(path.join(app, "server/vendor/ws/manifest.json"), "utf8"));
  if (wsManifest.package !== "ws" || wsManifest.version !== metadata.solaraWebSocketVersion) throw new Error("Invalid WebSocket runtime version");
  const wsFiles = new Set(["manifest.json"]);
  for (const file of wsManifest.files) {
    if (!/^(?:package\.json|index\.js|wrapper\.mjs|LICENSE|lib\/[a-z-]+\.js)$/.test(file.path)) throw new Error("Invalid WebSocket runtime path");
    const actual = createHash("sha256").update(await readFile(path.join(app, "server/vendor/ws", file.path))).digest("hex");
    if (actual !== file.sha256) throw new Error("Invalid WebSocket runtime checksum");
    wsFiles.add(file.path);
  }
  for (const notice of noticeManifest.files) {
    if (path.basename(notice.name) !== notice.name) throw new Error("Unsafe notice name");
    const actual = createHash("sha256").update(await readFile(path.join(app, "server/bin/notices", notice.name))).digest("hex");
    if (actual !== notice.sha256) throw new Error(`Invalid runtime notice: ${notice.name}`);
  }
  let files = 0;
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      const relative = path.relative(app, file).replaceAll("\\", "/");
      if (entry.isSymbolicLink() || /(^|\/)(node_modules|work|release|\.git|\.codex|\.aws|\.ssh|editor-drafts|credential-data|__pycache__)(\/|$)/i.test(relative)
          || /(^|\/)(auth\.json|ai-credentials\.bin|native-app-keys\.bin(?:\.[a-f0-9-]+\.tmp)?|language\.json|window-state\.json|\.env(?:\..*)?)$/i.test(relative)
          || /\.(?:log|pem|key|keyring|pfx|p12|mp4|webm|test\.mjs)$|_test\.py$/i.test(relative)) throw new Error(`Private or unexpected release file: ${relative}`);
      if (entry.isDirectory()) { await walk(file); continue; }
      if (!entry.isFile()) throw new Error(`Unexpected file type: ${relative}`);
      if (relative.startsWith("server/bin/runtime/") && !runtimeFiles.has(relative)) throw new Error(`Unexpected runtime file: ${relative}`);
      if (relative.startsWith("server/vendor/ws/") && !wsFiles.has(relative.slice("server/vendor/ws/".length))) throw new Error(`Unexpected WebSocket runtime file: ${relative}`);
      files++;
      if (relative.startsWith("dist/") && !relative.startsWith("dist/assets/") && !["index.html", ...PUBLIC_ASSETS].includes(relative.slice(5))) throw new Error(`Unapproved public asset: ${relative}`);
      if (!/\.(?:json|mjs|cjs|js|css|html|py|cs|ps1|md|txt|svg)$/.test(relative)) continue;
      const text = await readFile(file, "utf8");
      if (/[A-Z]:[\\/]+Users[\\/]+(?!Public[\\/]|<)/i.test(text)
          || /(?:sk-(?:proj-|svcacct-)?[a-zA-Z0-9_-]{24,}|gh[pousr]_[a-zA-Z0-9]{30,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/.test(text)
          || /solara-coast-loop|solara-wallpaper\.png/.test(text)) throw new Error(`Private path, credential pattern, or legacy media reference: ${relative}`);
    }
  }
  await walk(app);
  for (const name of PUBLIC_ASSETS) await readFile(path.join(app, "dist", name));
  return { version: info.version, commit: info.sourceCommit, applicationFiles: files };
}
