import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(await readFile(path.join(root, "package-lock.json"), "utf8"));
const notices = ["Solara Workspace: third-party production dependencies\n\nThe following notices are reproduced from the installed packages. Electron and the bundled Codex runtime include their own notices.\n"];
for (const [relative, metadata] of Object.entries(lock.packages).sort(([a], [b]) => a.localeCompare(b))) {
  if (!relative || metadata.dev) continue;
  const directory = path.resolve(root, relative);
  if (!directory.startsWith(path.join(root, "node_modules") + path.sep)) throw new Error("Unsafe dependency path");
  const pkg = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
  const files = (await readdir(directory)).filter(name => /^(licen[sc]e|copying|notice)(\..*)?$/i.test(name)).sort();
  if (pkg.name === "@novnc/novnc") {
    files.push(...(await readdir(path.join(directory, "docs"))).filter(name => /^LICENSE\./.test(name)).map(name => "docs/" + name), "vendor/pako/LICENSE");
  }
  if (!files.length) throw new Error(`No license notice found for ${pkg.name}`);
  notices.push(`\n${"=".repeat(72)}\n${pkg.name} ${pkg.version}\nLicense: ${pkg.license || metadata.license || "See notice below"}\n`);
  for (const name of files) notices.push(`\n--- ${name} ---\n${await readFile(path.join(directory, name), "utf8")}\n`);
}
const assets = path.join(root, "desktop/assets");
await mkdir(assets, { recursive: true });
await writeFile(path.join(assets, "THIRD-PARTY-NOTICES.txt"), notices.join("").replace(/[ \t]+$/gm, "").trimEnd() + "\n");
