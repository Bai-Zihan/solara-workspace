import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
const entries = git(["ls-files", "--stage", "-z"]).split("\0").filter(Boolean).map(line => {
  const match = /^(\d+) ([a-f0-9]+) (\d)\t([\s\S]+)$/.exec(line);
  if (!match || match[3] !== "0") throw new Error("Resolve the Git index before checking publication");
  return { mode: match[1], hash: match[2], name: match[4] };
});
if (!entries.length) throw new Error("No tracked files. Stage the intended public source before running this check.");
const names = new Set(entries.map(item => item.name)), problems = [];
const forbidden = /(?:^|\/)(?:node_modules|dist|release|work|outputs|coverage|__pycache__|\.codex|\.aws|\.ssh|\.solara|editor-drafts|credential-data)(?:\/|$)|^app\/server\/bin\/runtime(?:\/|-)|(?:^|\/)(?:auth\.json|ai-credentials\.bin|native-app-keys\.bin(?:\.[a-f0-9-]+\.tmp)?|language\.json|window-state\.json)$|\.(?:log|tgz|zip|pem|key|keyring|pfx|p12)$/i;
const secrets = [
  ["possible provider key", /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b/g],
  ["possible GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g],
  ["possible AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ["private key material", /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/g],
  ["personal Windows home path", /[A-Za-z]:[\\/]+Users[\\/]+(?!Public\b|Default\b|<|YOUR_USER\b|USER_NAME\b)[A-Za-z0-9_.-]+/g]
];
const demoUsers = new Set(["user", "test", "tester", "qa", "demo", "example", "alice", "bob"]);
let total = 0;
for (const entry of entries) {
  const { name, hash } = entry;
  if (entry.mode === "120000") problems.push(`${name}: symbolic links are not allowed in the published source`);
  if (forbidden.test(name) || /(?:^|\/)\.env(?:\.|$)/.test(name) && !name.endsWith(".example")) problems.push(`${name}: local/private/generated path is staged`);
  const size = Number(git(["cat-file", "-s", hash]).trim()); total += size;
  if (size > 25 * 1024 * 1024) problems.push(`${name}: exceeds the repository's 25 MiB per-file limit; use a verified download instead`);
  if (/\.(?:png|ico|mp4|webm)$/i.test(name)) continue;
  if (size > 2 * 1024 * 1024) { problems.push(`${name}: oversized non-media file needs manual review`); continue; }
  const content = git(["cat-file", "blob", hash]);
  for (const [label, pattern] of secrets) {
    pattern.lastIndex = 0;
    if (pattern.test(content)) problems.push(`${name}: ${label} (matched value intentionally not printed)`);
  }
  for (const match of content.matchAll(/\/home\/([A-Za-z][A-Za-z0-9_-]*)\//g)) {
    if (!demoUsers.has(match[1])) problems.push(`${name}: non-example Linux home path (value intentionally not printed)`);
  }
  if (!name.endsWith(".md")) continue;
  for (const match of content.matchAll(/!?\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
    const raw = match[1].replace(/^<|>$/g, "").split(/\s+["']/)[0];
    if (/^(?:https?:|mailto:|#)/i.test(raw)) continue;
    if (/^[a-z]+:/i.test(raw)) { problems.push(`${name}: non-portable documentation link`); continue; }
    const destination = decodeURIComponent(raw.split(/[?#]/)[0]);
    const relative = path.posix.normalize(path.posix.join(path.posix.dirname(name), destination));
    if (relative.startsWith("../") || !names.has(relative) && ![...names].some(file => file.startsWith(relative + "/"))) problems.push(`${name}: broken or unpublished relative link ${raw}`);
  }
}
if (problems.length) { console.error([...new Set(problems)].join("\n")); process.exitCode = 1; }
else console.log(`Public source check passed: ${entries.length} staged/tracked files, ${(total / 1024 / 1024).toFixed(1)} MiB. No matching credential patterns, private data paths, oversized files or broken relative documentation links.`);
