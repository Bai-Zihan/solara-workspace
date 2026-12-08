import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

export async function copyWsRuntime(root, applicationDirectory) {
  const directory = path.join(root, "node_modules/ws");
  const expected = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")).dependencies.ws;
  const metadata = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
  if (metadata.name !== "ws" || metadata.version !== expected) throw new Error("Unexpected WebSocket runtime version");
  const files = ["package.json", "index.js", "wrapper.mjs", "LICENSE", ...(await readdir(path.join(directory, "lib"))).filter(name => /^[a-z-]+\.js$/.test(name)).map(name => "lib/" + name)];
  const destination = path.join(applicationDirectory, "server/vendor/ws");
  const manifest = { package: "ws", version: expected, source: "https://github.com/websockets/ws", files: [] };
  for (const file of files) {
    const target = path.join(destination, file); await mkdir(path.dirname(target), { recursive: true });
    await cp(path.join(directory, file), target);
    manifest.files.push({ path: file, sha256: createHash("sha256").update(await readFile(target)).digest("hex") });
  }
  await writeFile(path.join(destination, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}
