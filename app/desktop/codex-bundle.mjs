import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, copyFile, lstat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";

const expectedFiles = ["bin/codex", "bin/codex-code-mode-host", "codex-path/rg", "codex-resources/bwrap", "codex-package.json"];
export function validateManifest(value) {
  if (!value || !/^\d+\.\d+\.\d+$/.test(value.version) || value.source !== `https://registry.npmjs.org/@openai/codex/-/codex-${value.version}-linux-x64.tgz`
    || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(value.integrity) || !Array.isArray(value.files) || value.files.length !== expectedFiles.length
    || value.files.some((item, index) => item?.path !== expectedFiles[index] || !/^[a-f0-9]{64}$/.test(item.sha256))) throw new Error("Invalid pinned Codex manifest");
  return value;
}
async function digest(filename, algorithm, encoding = "hex") {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest(encoding);
}
async function regularFile(directory, relative) {
  let current = path.resolve(directory);
  const root = await lstat(current);
  if (!root.isDirectory() || root.isSymbolicLink()) throw new Error("Unsafe Codex runtime directory");
  const parts = relative.split("/");
  for (const [index, part] of parts.entries()) {
    if (!part || part === "." || part === "..") throw new Error("Unsafe Codex runtime path");
    current = path.join(current, part);
    const info = await lstat(current);
    if (info.isSymbolicLink() || (index === parts.length - 1 ? !info.isFile() : !info.isDirectory())) throw new Error("Unsafe Codex runtime file");
  }
  return current;
}
export async function verifyRuntime(directory, manifest) {
  validateManifest(manifest);
  try {
    for (const file of manifest.files) if (await digest(await regularFile(directory, file.path), "sha256") !== file.sha256) return false;
    return true;
  } catch (error) { if (error.code === "ENOENT") return false; throw error; }
}
export async function verifyArchive(filename, manifest) {
  validateManifest(manifest);
  if ("sha512-" + await digest(filename, "sha512", "base64") !== manifest.integrity) throw new Error("Codex archive checksum mismatch; no runtime was replaced");
}
export async function downloadArchive(filename, manifest, fetchImpl = fetch) {
  validateManifest(manifest);
  const temporary = filename + ".download-" + randomUUID();
  try {
    const response = await fetchImpl(manifest.source, { redirect: "error", signal: AbortSignal.timeout(300000) });
    if (!response.ok || !response.body) throw new Error("Could not download the pinned official Codex archive");
    let received = 0;
    const limit = new Transform({ transform(chunk, _encoding, callback) {
      received += chunk.length;
      callback(received > 300 * 1024 * 1024 ? new Error("Codex download exceeds the size limit") : null, chunk);
    } });
    await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(temporary, { flags: "wx", mode: 0o600 }));
    await verifyArchive(temporary, manifest);
    await rename(temporary, filename);
  } finally { await rm(temporary, { force: true }); }
}
async function removeTemporary(directory, parent, prefix) {
  const resolved = path.resolve(directory);
  if (path.dirname(resolved) !== path.resolve(parent) || !path.basename(resolved).startsWith(prefix)) throw new Error("Unsafe runtime cleanup directory");
  await rm(resolved, { recursive: true, force: true });
}
export async function prepareBundle(root, manifest, { fetchImpl = fetch, log = console.log } = {}) {
  validateManifest(manifest);
  const bin = path.join(root, "server/bin"), runtime = path.join(bin, "runtime");
  if (await verifyRuntime(runtime, manifest)) { log(`Official Codex ${manifest.version} is already verified.`); return; }
  const work = path.join(root, "work"); await mkdir(work, { recursive: true }); await mkdir(bin, { recursive: true });
  const archive = path.join(work, `openai-codex-${manifest.version}-linux-x64.tgz`);
  try { await lstat(archive); } catch (error) {
    if (error.code !== "ENOENT") throw error;
    log(`Downloading official Codex ${manifest.version}; no credentials or model calls are involved.`);
    await downloadArchive(archive, manifest, fetchImpl);
  }
  const archiveInfo = await lstat(archive);
  if (!archiveInfo.isFile() || archiveInfo.isSymbolicLink()) throw new Error("Unsafe Codex archive cache");
  await verifyArchive(archive, manifest);
  const extracted = await mkdtemp(path.join(work, "codex-extract-")), stage = await mkdtemp(path.join(bin, "runtime-stage-"));
  let backup, keepBackup = false;
  try {
    const prefix = "package/vendor/x86_64-unknown-linux-musl";
    execFileSync(process.platform === "win32" ? "tar.exe" : "tar", ["-xzf", archive, "-C", extracted, ...manifest.files.map(file => `${prefix}/${file.path}`)], { windowsHide: true, stdio: "inherit" });
    for (const file of manifest.files) {
      const source = await regularFile(path.join(extracted, prefix), file.path), target = path.join(stage, file.path);
      await mkdir(path.dirname(target), { recursive: true }); await copyFile(source, target);
      if (!file.path.endsWith(".json")) await chmod(target, 0o755);
    }
    if (!await verifyRuntime(stage, manifest)) throw new Error("Codex runtime checksum mismatch; no runtime was replaced");
    try {
      await lstat(runtime); backup = await mkdtemp(path.join(bin, "runtime-backup-"));
      await rename(runtime, path.join(backup, "previous"));
    } catch (error) { if (error.code !== "ENOENT") throw error; }
    try { await rename(stage, runtime); }
    catch (error) {
      if (backup) { try { await rename(path.join(backup, "previous"), runtime); } catch { keepBackup = true; throw new Error("Runtime publication failed; the previous runtime was retained in its runtime-backup directory"); } }
      throw error;
    }
    log(`Prepared and verified official Codex ${manifest.version} (${manifest.files.length} runtime files).`);
  } finally {
    await removeTemporary(extracted, work, "codex-extract-");
    await removeTemporary(stage, bin, "runtime-stage-");
    if (backup && !keepBackup) await removeTemporary(backup, bin, "runtime-backup-");
  }
}
