import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

const codex = "https://raw.githubusercontent.com/openai/codex/2d42293d1d32079068f1e4ed8aa70fdbf146ec01";
const ripgrep = "https://raw.githubusercontent.com/BurntSushi/ripgrep/669cb4c755db20b26c3af3d923c042ae224c7496";
const sources = [
  ["CODEX-NOTICE.txt", `${codex}/NOTICE`],
  ["BUBBLEWRAP-LGPL-2.0.txt", `${codex}/codex-rs/vendor/bubblewrap/COPYING`],
  ["RIPGREP-COPYING.txt", `${ripgrep}/COPYING`],
  ["RIPGREP-MIT.txt", `${ripgrep}/LICENSE-MIT`],
  ["RIPGREP-UNLICENSE.txt", `${ripgrep}/UNLICENSE`],
  ["RATATUI-MIT.txt", "https://raw.githubusercontent.com/ratatui/ratatui/ratatui-v0.30.2/LICENSE"],
  ["PCRE2-LICENSE.txt", "https://raw.githubusercontent.com/PCRE2Project/pcre2/pcre2-10.45/LICENCE.md"],
  ["V8-LICENSE.txt", "https://raw.githubusercontent.com/v8/v8/15.2.124.1/LICENSE"],
  ["MUSL-COPYRIGHT.txt", "https://raw.githubusercontent.com/ifduyue/musl/v1.2.5/COPYRIGHT"],
  ["LIBCAP-LICENSE.txt", "https://raw.githubusercontent.com/mhiramat/libcap/8c67abc3f5cfa8310dae21e5db464fd990cb71a2/License"]
];
const directory = new URL("../server/bin/notices/", import.meta.url);
await mkdir(directory, { recursive: true });
const files = [];
for (const [name, source] of sources) {
  const response = await fetch(source, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Notice download failed (${response.status}): ${source}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 50 || /^\s*</.test(bytes.toString("utf8"))) throw new Error(`Invalid plain-text notice: ${name}`);
  await writeFile(new URL(name, directory), bytes);
  files.push({ name, source, sha256: createHash("sha256").update(bytes).digest("hex") });
  console.log(`Prepared ${name}`);
}
await writeFile(new URL("manifest.json", directory), JSON.stringify({
  codexSourceCommit: "2d42293d1d32079068f1e4ed8aa70fdbf146ec01",
  ripgrepSourceCommit: "669cb4c755db20b26c3af3d923c042ae224c7496", files
}, null, 2) + "\n");
