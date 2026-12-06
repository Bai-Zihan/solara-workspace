import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareBundle } from "./codex-bundle.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(path.join(root, "server/bin/codex-manifest.json"), "utf8"));
await readFile(path.join(root, "server/bin/CODEX-LICENSE.txt"));
await prepareBundle(root, manifest);
