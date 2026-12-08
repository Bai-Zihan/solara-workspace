import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import { createCachedLoader } from "./cache.mjs";
import { serveStaticFile } from "./static-files.mjs";
import { checkRuntimeRequest, createRuntimeRouter } from "./runtime.mjs";
import { callFiles, createFilesRouter } from "./files.mjs";
import { createContainersRouter } from "./containers.mjs";
import { createOperationsRouter } from "./operations.mjs";
import { AiManager, createAiRouter } from "./ai.mjs";
import { EmbeddedApps, createEmbeddedAppsRouter, attachEmbeddedDisplays } from "./embedded-apps.mjs";
import { createApplicationKeyringClient } from "./app-keyring.mjs";
import { APP_VERSION } from "../shared/version.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");
const serveDist = process.argv.includes("--serve-dist");
const port = Number(process.env.SOLARA_API_PORT || (serveDist ? 4173 : 4174));
const host = "127.0.0.1";
const MAX_BODY = 64 * 1024;
const MAX_OUTPUT = 512 * 1024;
let previousNetworkSample = null;
const getWslState = createCachedLoader(readWslState, 30_000);
const getHostIndicators = createCachedLoader(readHostIndicators, 60_000);
const getStatusPayload = createCachedLoader(readStatusPayload, 5_000);

function runFile(file, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(file, args, {
      windowsHide: true,
      timeout,
      maxBuffer: MAX_OUTPUT,
      encoding: "buffer"
    }, (error, stdout = "", stderr = "") => {
      resolve({
        ok: !error,
        code: typeof error?.code === "number" ? error.code : error ? 1 : 0,
        stdout: decodeCommandOutput(stdout),
        stderr: decodeCommandOutput(stderr),
        error: error?.message || ""
      });
    });
  });
}

function decodeCommandOutput(value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value || "");
  if (!buffer.length) return "";
  const nulBytes = buffer.subarray(0, Math.min(buffer.length, 256))
    .reduce((count, byte) => count + (byte === 0 ? 1 : 0), 0);
  const encoding = nulBytes > Math.min(buffer.length, 256) / 5 ? "utf16le" : "utf8";
  return buffer.toString(encoding).replace(/^\uFEFF/, "").replace(/\0/g, "");
}

function runWithInput(file, args, input, timeout = 8000) {
  return new Promise((resolve) => {
    const child = spawn(file, args, {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;
    const timer = setTimeout(() => child.kill(), timeout);
    const finish = (code, error = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ok: code === 0 && !error,
        code: typeof code === "number" ? code : 1,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: decodeWslStderr(stderrChunks),
        error
      });
    };
    child.stdout.on("data", (chunk) => {
      stdoutChunks.push(chunk);
      if (stdoutChunks.reduce((size, item) => size + item.length, 0) > MAX_OUTPUT) child.kill();
    });
    child.stderr.on("data", (chunk) => {
      stderrChunks.push(chunk);
      if (stderrChunks.reduce((size, item) => size + item.length, 0) > MAX_OUTPUT) child.kill();
    });
    child.on("error", (error) => finish(1, error.message));
    child.on("close", (code) => finish(code));
    child.stdin.end(`${input}\n`);
  });
}

function decodeWslStderr(chunks) {
  let buffer = Buffer.concat(chunks);
  const warningPrefix = Buffer.from("wsl:", "utf16le");
  const warningEnd = Buffer.from("\r\n", "utf16le");
  while (buffer.length >= warningPrefix.length && buffer.subarray(0, warningPrefix.length).equals(warningPrefix)) {
    const end = buffer.indexOf(warningEnd);
    if (end < 0) return "";
    buffer = buffer.subarray(end + warningEnd.length);
  }
  return buffer.toString("utf8").replace(/\0/g, "");
}

function runWslScript(distro, script, timeout = 8000) {
  return runWithInput("wsl.exe", ["-d", distro, "--", "bash", "-s"], script, timeout);
}

function runWslScriptAsRoot(distro, script, timeout = 120000) {
  return runWithInput("wsl.exe", ["-d", distro, "-u", "root", "--", "bash", "-s"], script, timeout);
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'\"'\"'`)}'`;
}

async function readWslState() {
  const list = await runFile("wsl.exe", ["--list", "--quiet"]);
  const distros = list.ok
    ? list.stdout.split(/\r?\n/).map((item) => item.trim()).filter(Boolean)
    : [];
  const defaultDistro = distros[0] || null;

  return {
    installed: distros.length > 0,
    distros,
    defaultDistro,
    status: distros.length > 0 ? "Connected" : "No distro connected",
    detail: list.ok ? "" : (list.stderr || list.error)
  };
}

function cpuTimes() {
  return os.cpus().reduce((total, cpu) => {
    const values = Object.values(cpu.times);
    return {
      idle: total.idle + cpu.times.idle,
      total: total.total + values.reduce((sum, value) => sum + value, 0)
    };
  }, { idle: 0, total: 0 });
}

async function getHostCpuPercent() {
  const before = cpuTimes();
  await new Promise((resolve) => setTimeout(resolve, 100));
  const after = cpuTimes();
  const total = after.total - before.total;
  const idle = after.idle - before.idle;
  return total > 0 ? Math.round((1 - idle / total) * 100) : 0;
}

async function readHostIndicators() {
  const activeInterfaces = Object.entries(os.networkInterfaces())
    .flatMap(([name, entries]) => (entries || [])
      .filter((entry) => !entry.internal && entry.address)
      .map((entry) => ({ name, entry })));
  const primaryInterface = activeInterfaces.find(({ entry }) => entry.family === "IPv4")
    || activeInterfaces[0];
  const fallback = {
    networkConnected: Boolean(primaryInterface),
    networkName: primaryInterface?.name || "",
    networkInterface: primaryInterface?.name || "",
    audioAvailable: null,
    audioName: "",
    batteryPresent: false,
    batteryPercent: null,
    batteryCharging: false,
    powerSource: "unknown"
  };
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    "$network=Get-NetConnectionProfile | Where-Object {$_.IPv4Connectivity -ne 'Disconnected' -or $_.IPv6Connectivity -ne 'Disconnected'} | Select-Object -First 1",
    "$battery=Get-CimInstance Win32_Battery | Select-Object -First 1",
    "$audio=Get-CimInstance Win32_SoundDevice | Where-Object {$_.Status -eq 'OK'} | Select-Object -First 1",
    "[ordered]@{networkConnected=[bool]$network;networkName=[string]$network.Name;networkInterface=[string]$network.InterfaceAlias;audioAvailable=[bool]$audio;audioName=[string]$audio.Name;batteryPresent=[bool]$battery;batteryPercent=$(if($battery){[int]$battery.EstimatedChargeRemaining}else{$null});batteryStatus=$(if($battery){[int]$battery.BatteryStatus}else{$null})} | ConvertTo-Json -Compress"
  ].join("; ");
  const result = await runFile(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    6000
  );
  if (!result.ok || !result.stdout.trim()) return fallback;
  try {
    const parsed = JSON.parse(result.stdout.trim());
    const batteryStatus = Number(parsed.batteryStatus);
    return {
      networkConnected: Boolean(parsed.networkConnected || fallback.networkConnected),
      networkName: parsed.networkName || fallback.networkName,
      networkInterface: parsed.networkInterface || fallback.networkInterface,
      audioAvailable: Boolean(parsed.audioAvailable),
      audioName: parsed.audioName || "",
      batteryPresent: Boolean(parsed.batteryPresent),
      batteryPercent: parsed.batteryPercent != null && Number.isFinite(Number(parsed.batteryPercent))
        ? Number(parsed.batteryPercent)
        : null,
      batteryCharging: [6, 7, 8, 9].includes(batteryStatus),
      powerSource: parsed.batteryPresent && batteryStatus === 1 ? "battery" : "ac"
    };
  } catch {
    return fallback;
  }
}

function getSystemStats(cpuPercent, linux = {}) {
  const cpus = os.cpus();
  const totalMemory = os.totalmem();
  const freeMemory = os.freemem();
  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    cpuModel: cpus[0]?.model || "Unknown CPU",
    cpuCores: cpus.length,
    memoryUsed: totalMemory - freeMemory,
    memoryTotal: totalMemory,
    memoryPercent: Math.round(((totalMemory - freeMemory) / totalMemory) * 100),
    uptime: os.uptime(),
    cpuPercent,
    diskUsed: linux.diskUsed || 0,
    diskTotal: linux.diskTotal || 0,
    diskPercent: linux.diskPercent || 0,
    networkRxRate: linux.networkRxRate || 0,
    networkTxRate: linux.networkTxRate || 0
  };
}

function resolveDistro(state, requested) {
  return requested && state.distros.includes(requested) ? requested : state.defaultDistro;
}

async function executeWslCommand(command, distro, cwd, timeout = 120000) {
  const state = await getWslState();
  if (!state.installed) {
    return {
      ok: false,
      code: 127,
      stdout: "",
      stderr: "No WSL distribution is connected. Install or import a distribution, then retry.",
      unavailable: true
    };
  }

  const target = resolveDistro(state, distro);
  const script = [
    cwd ? `cd -- ${shellQuote(cwd)} || exit 1` : "",
    command,
    "__solara_exit_code=$?",
    "printf '\\0SOLARA_CWD\\0%s\\0' \"$PWD\"",
    "exit \"$__solara_exit_code\""
  ].filter(Boolean).join("\n");
  const result = await runWslScript(target, script, timeout);
  const marker = "\0SOLARA_CWD\0";
  const markerIndex = result.stdout.lastIndexOf(marker);
  let nextCwd = cwd || "";
  if (markerIndex >= 0) {
    const cwdStart = markerIndex + marker.length;
    const cwdEnd = result.stdout.indexOf("\0", cwdStart);
    nextCwd = cwdEnd >= 0 ? result.stdout.slice(cwdStart, cwdEnd) : nextCwd;
    result.stdout = result.stdout.slice(0, markerIndex).replace(/\n$/, "");
  }
  return { ...result, cwd: nextCwd, distro: target };
}

function parseNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function getLinuxMetrics(state) {
  if (!state.installed) return {};
  const target = resolveDistro(state);
  const script = [
    ". /etc/os-release",
    "read -r _ u1 n1 s1 i1 w1 q1 x1 t1 rest < /proc/stat",
    "sleep 0.12",
    "read -r _ u2 n2 s2 i2 w2 q2 x2 t2 rest < /proc/stat",
    "total1=$((u1+n1+s1+i1+w1+q1+x1+t1)); total2=$((u2+n2+s2+i2+w2+q2+x2+t2))",
    "idle1=$((i1+w1)); idle2=$((i2+w2)); delta=$((total2-total1)); idle=$((idle2-idle1))",
    "cpu=0; if [ \"$delta\" -gt 0 ]; then cpu=$(((delta-idle)*100/delta)); fi",
    "read -r disk_total disk_used disk_pct < <(df -Pk / | awk 'NR==2 {print $2*1024,$3*1024,$5}')",
    "disk_pct=${disk_pct%\\%}",
    "read -r rx tx < <(awk -F'[: ]+' '/^[ ]*(eth|en|wlan)[^:]*:/{rx+=$3; tx+=$11} END{print rx+0,tx+0}' /proc/net/dev)",
    "systemd=false; if [ \"$(ps -p 1 -o comm= 2>/dev/null)\" = systemd ]; then systemd=true; fi",
    "printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s,%s\\t%s\\t%s\\n' \"$PRETTY_NAME\" \"$(uname -r)\" \"$systemd\" \"$cpu\" \"$disk_total\" \"$disk_used\" \"$disk_pct\" \"$rx\" \"$tx\" \"$HOME\" \"$USER\""
  ].join("\n");
  const result = await runWslScript(target, script, 10000);
  if (!result.ok || !result.stdout.trim()) return {};
  const [osName, kernel, systemd, cpu, diskTotal, diskUsed, diskPercent, network, home, user] = result.stdout.trim().split("\t");
  const [rx, tx] = (network || "0,0").split(",").map(parseNumber);
  const now = Date.now();
  let networkRxRate = 0;
  let networkTxRate = 0;
  if (previousNetworkSample && previousNetworkSample.distro === target) {
    const seconds = Math.max((now - previousNetworkSample.at) / 1000, 0.1);
    networkRxRate = Math.max(0, Math.round((rx - previousNetworkSample.rx) / seconds));
    networkTxRate = Math.max(0, Math.round((tx - previousNetworkSample.tx) / seconds));
  }
  previousNetworkSample = { distro: target, at: now, rx, tx };
  return {
    osName,
    kernel,
    systemd: systemd === "true",
    home,
    user,
    cpuPercent: parseNumber(cpu),
    diskTotal: parseNumber(diskTotal),
    diskUsed: parseNumber(diskUsed),
    diskPercent: parseNumber(diskPercent),
    networkRxRate,
    networkTxRate
  };
}

async function readStatusPayload() {
  const linuxRequest = getWslState().then(async (state) => ({ state, linux: await getLinuxMetrics(state) }));
  const [{ state, linux }, hostCpu, hostIndicators] = await Promise.all([
    linuxRequest,
    getHostCpuPercent(),
    getHostIndicators()
  ]);
  const wsl = {
    ...state,
    osName: linux.osName,
    kernel: linux.kernel,
    systemd: linux.systemd,
    home: linux.home,
    user: linux.user
  };
  return { wsl, system: getSystemStats(linux.cpuPercent ?? hostCpu, linux), host: hostIndicators };
}

async function getProjects(state, distro) {
  if (!state.installed) return { home: "", distro: null, projects: [] };
  const target = resolveDistro(state, distro);
  const script = [
    "home=$HOME",
    "printf 'HOME\\t%s\\n' \"$home\"",
    "find \"$home\" -mindepth 1 -maxdepth 2 -type d ! -path '*/.*' -printf '%T@\\t%p\\n' 2>/dev/null | sort -nr | head -n 36 | while IFS=$'\\t' read -r modified item; do",
    "kind=folder",
    "[ -d \"$item/.git\" ] && kind=git",
    "[ -f \"$item/package.json\" ] && kind=node",
    "{ [ -f \"$item/pyproject.toml\" ] || [ -f \"$item/requirements.txt\" ]; } && kind=python",
    "[ -f \"$item/Cargo.toml\" ] && kind=rust",
    "[ -f \"$item/go.mod\" ] && kind=go",
    "size=$(du -sk \"$item\" 2>/dev/null | awk '{print $1*1024}')",
    "printf 'ITEM\\t%s\\t%s\\t%s\\t%s\\n' \"$modified\" \"$kind\" \"${size:-0}\" \"$item\"",
    "done"
  ].join("\n");
  const result = await runWslScript(target, script, 20000);
  if (!result.ok) throw new Error(result.stderr || "Unable to list projects");
  let home = "";
  const projects = [];
  for (const line of result.stdout.split(/\r?\n/)) {
    const fields = line.split("\t");
    if (fields[0] === "HOME") home = fields.slice(1).join("\t");
    if (fields[0] !== "ITEM" || fields.length < 5) continue;
    const itemPath = fields.slice(4).join("\t");
    projects.push({
      name: itemPath.split("/").filter(Boolean).pop() || itemPath,
      path: itemPath,
      kind: fields[2],
      sizeBytes: parseNumber(fields[3]),
      modifiedAt: Math.round(parseNumber(fields[1]) * 1000)
    });
  }
  return { home, distro: target, projects };
}


async function getSystemDetails(state, distro) {
  if (!state.installed) return { services: [], failedServices: 0, hostname: "", shell: "", user: "", home: "" };
  const target = resolveDistro(state, distro);
  const script = [
    "printf 'META\\t%s\\t%s\\t%s\\t%s\\n' \"$(hostname)\" \"$SHELL\" \"$USER\" \"$HOME\"",
    "printf 'FAILED\\t%s\\n' \"$(systemctl --failed --no-legend --no-pager 2>/dev/null | grep -c . || true)\"",
    "systemctl list-units --type=service --all --plain --no-legend --no-pager 2>/dev/null | head -n 30 | awk '{if($1 ~ /\\.service$/){unit=$1; active=$3; substate=$4; $1=$2=$3=$4=\"\"}else{unit=$2; active=$4; substate=$5; $1=$2=$3=$4=$5=\"\"} sub(/^ +/,\"\"); printf \"SERVICE\\t%s\\t%s\\t%s\\t%s\\n\", unit, active, substate, $0}'"
  ].join("; ");
  const result = await runWslScript(target, script, 10000);
  if (!result.ok && !result.stdout) throw new Error(result.stderr || "Unable to read system services");
  const payload = { services: [], failedServices: 0, hostname: "", shell: "", user: "", home: "" };
  for (const line of result.stdout.split(/\r?\n/)) {
    const fields = line.split("\t");
    if (fields[0] === "META") {
      [, payload.hostname, payload.shell, payload.user, payload.home] = fields;
    } else if (fields[0] === "FAILED") {
      payload.failedServices = parseNumber(fields[1]);
    } else if (fields[0] === "SERVICE") {
      payload.services.push({ name: fields[1], active: fields[2], sub: fields[3], description: fields.slice(4).join("\t") });
    }
  }
  return payload;
}

async function getMaintenance(state, distro) {
  if (!state.installed) return { installedPackages: 0, upgradablePackages: 0, aptCacheBytes: 0, journalBytes: 0, failedServices: 0, lastUpdated: "" };
  const target = resolveDistro(state, distro);
  const script = [
    "installed=$(dpkg-query -W -f='${binary:Package}\\n' 2>/dev/null | wc -l)",
    "upgradable=$(apt list --upgradable 2>/dev/null | tail -n +2 | wc -l)",
    "cache=$(du -sb /var/cache/apt/archives 2>/dev/null | awk '{print $1+0}')",
    "journal=$(journalctl --disk-usage 2>/dev/null | grep -oE '[0-9.]+[KMGT]?' | tail -1)",
    "failed=$(systemctl --failed --no-legend --no-pager 2>/dev/null | grep -c . || true)",
    "updated=$(stat -c %y /var/lib/apt/lists 2>/dev/null | cut -d. -f1)",
    "printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' \"$installed\" \"$upgradable\" \"$cache\" \"$journal\" \"$failed\" \"$updated\""
  ].join("; ");
  const result = await runWslScript(target, script, 20000);
  if (!result.ok && !result.stdout) throw new Error(result.stderr || "Unable to read maintenance status");
  const [installedPackages, upgradablePackages, aptCacheBytes, journalRaw, failedServices, lastUpdated] = result.stdout.trim().split("\t");
  const unitScale = { K: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 };
  const journalMatch = (journalRaw || "").match(/^([\d.]+)([KMGT])?$/i);
  const journalBytes = journalMatch ? Math.round(Number(journalMatch[1]) * (unitScale[journalMatch[2]?.toUpperCase()] || 1)) : 0;
  return {
    installedPackages: parseNumber(installedPackages),
    upgradablePackages: parseNumber(upgradablePackages),
    aptCacheBytes: parseNumber(aptCacheBytes),
    journalBytes,
    failedServices: parseNumber(failedServices),
    lastUpdated: lastUpdated || ""
  };
}

const PACKAGE_NAME = /^[a-z0-9][a-z0-9+.-]*(?::[a-z0-9][a-z0-9-]*)?$/i;
const DESKTOP_ID = /^[a-z0-9][a-z0-9_.+-]*\.desktop$/i;
const FEATURED_PACKAGES = [
  "gimp",
  "vlc",
  "gedit",
  "htop",
  "ripgrep",
  "git",
  "curl",
  "ffmpeg",
  "inkscape",
  "filezilla",
  "audacity",
  "sqlitebrowser"
];

function validatePackageName(value) {
  if (typeof value !== "string" || !PACKAGE_NAME.test(value) || value.length > 120) {
    throw new Error("Invalid APT package name");
  }
  return value;
}

function parsePackageRecords(stdout) {
  const fields = stdout.split("\0");
  const packages = [];
  for (let index = 0; index < fields.length; index += 8) {
    if (fields[index] !== "PKG" || index + 7 >= fields.length) continue;
    packages.push({
      name: fields[index + 1],
      version: fields[index + 2] === "(none)" ? "" : fields[index + 2],
      installedVersion: fields[index + 3],
      description: fields[index + 4],
      section: fields[index + 5],
      installed: fields[index + 6] === "true",
      upgradable: fields[index + 7] === "true"
    });
  }
  return packages;
}

async function getPackages(state, distro, mode, query) {
  if (!state.installed) return { distro: null, mode, query, packages: [] };
  const target = resolveDistro(state, distro);
  const normalizedMode = ["search", "installed", "updates"].includes(mode) ? mode : "search";
  const normalizedQuery = typeof query === "string" ? query.trim().slice(0, 80) : "";
  let script;
  if (normalizedMode === "installed") {
    const filter = normalizedQuery
      ? `grep -iF -- ${shellQuote(normalizedQuery)}`
      : "cat";
    script = [
      `dpkg-query -W -f='\${binary:Package}\\t\${Version}\\n' 2>/dev/null | sort | ${filter} | head -n 120 | while IFS=$'\\t' read -r pkg installed; do`,
      "  [ -n \"$pkg\" ] || continue",
      "  printf 'PKG\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0' \"$pkg\" \"$installed\" \"$installed\" '' 'installed' 'true' 'false'",
      "done"
    ].join("\n");
  } else if (normalizedMode === "updates") {
    const filter = normalizedQuery
      ? `grep -iF -- ${shellQuote(normalizedQuery)}`
      : "cat";
    script = [
      `apt list --upgradable 2>/dev/null | tail -n +2 | ${filter} | head -n 120 | while IFS= read -r line; do`,
      "  [ -n \"$line\" ] || continue",
      "  pkg=${line%%/*}",
      "  remainder=${line#* }",
      "  candidate=${remainder%% *}",
      "  installed=$(dpkg-query -W -f='${Version}' \"$pkg\" 2>/dev/null || true)",
      "  [ -n \"$pkg\" ] && [ -n \"$candidate\" ] || continue",
      "  printf 'PKG\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0' \"$pkg\" \"$candidate\" \"$installed\" '' 'updates' 'true' 'true'",
      "done"
    ].join("\n");
  } else if (normalizedQuery) {
    const source = `apt-cache pkgnames | grep -iF -- ${shellQuote(normalizedQuery)} | head -n 40`;
    script = [
      `(${source}) | while IFS= read -r pkg; do`,
      "  [ -n \"$pkg\" ] || continue",
      "  candidate=$(apt-cache policy \"$pkg\" 2>/dev/null | awk '/Candidate:/{print $2; exit}')",
      "  [ -n \"$candidate\" ] && [ \"$candidate\" != '(none)' ] || continue",
      "  installed=$(dpkg-query -W -f='${Version}' \"$pkg\" 2>/dev/null || true)",
      "  metadata=$(apt-cache show --no-all-versions \"$pkg\" 2>/dev/null | awk -F': ' 'BEGIN{OFS=\"\\t\"} /^Description-en:|^Description:/{if (!description) description=$2} /^Section:/{if (!section) section=$2} END{print description, section}')",
      "  IFS=$'\\t' read -r description section <<< \"$metadata\"",
      "  present=false; [ -n \"$installed\" ] && present=true",
      "  upgradable=false; [ -n \"$installed\" ] && [ \"$candidate\" != \"$installed\" ] && upgradable=true",
      "  printf 'PKG\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0' \"$pkg\" \"$candidate\" \"$installed\" \"$description\" \"$section\" \"$present\" \"$upgradable\"",
      "done"
    ].join("\n");
  } else {
    const source = `printf '%s\\n' ${FEATURED_PACKAGES.map(shellQuote).join(" ")}`;
    script = [
      `(${source}) | while IFS= read -r pkg; do`,
      "  [ -n \"$pkg\" ] || continue",
      "  candidate=$(apt-cache policy \"$pkg\" 2>/dev/null | awk '/Candidate:/{print $2; exit}')",
      "  [ -n \"$candidate\" ] && [ \"$candidate\" != '(none)' ] || continue",
      "  installed=$(dpkg-query -W -f='${Version}' \"$pkg\" 2>/dev/null || true)",
      "  metadata=$(apt-cache show --no-all-versions \"$pkg\" 2>/dev/null | awk -F': ' 'BEGIN{OFS=\"\\t\"} /^Description-en:|^Description:/{if (!description) description=$2} /^Section:/{if (!section) section=$2} END{print description, section}')",
      "  IFS=$'\\t' read -r description section <<< \"$metadata\"",
      "  present=false; [ -n \"$installed\" ] && present=true",
      "  upgradable=false; [ -n \"$installed\" ] && [ \"$candidate\" != \"$installed\" ] && upgradable=true",
      "  printf 'PKG\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0' \"$pkg\" \"$candidate\" \"$installed\" \"$description\" \"$section\" \"$present\" \"$upgradable\"",
      "done"
    ].join("\n");
  }
  const result = await runWslScript(target, script, 30000);
  if (!result.ok && !result.stdout) throw new Error(result.stderr || "Unable to query APT packages");
  return {
    distro: target,
    mode: normalizedMode,
    query: normalizedQuery,
    packages: parsePackageRecords(result.stdout)
  };
}

async function getPackageDetails(state, distro, packageName) {
  if (!state.installed) throw new Error("No WSL distribution connected");
  const target = resolveDistro(state, distro);
  const name = validatePackageName(packageName);
  const script = [
    `pkg=${shellQuote(name)}`,
    "candidate=$(apt-cache policy \"$pkg\" 2>/dev/null | awk '/Candidate:/{print $2; exit}')",
    "[ -n \"$candidate\" ] && [ \"$candidate\" != '(none)' ] || { printf 'ERROR\\0Package not found\\0'; exit 2; }",
    "installed=$(dpkg-query -W -f='${Version}' \"$pkg\" 2>/dev/null || true)",
    "description=$(apt-cache show --no-all-versions \"$pkg\" 2>/dev/null | awk -F': ' '/^Description-en:|^Description:/{print $2; exit}')",
    "section=$(apt-cache show --no-all-versions \"$pkg\" 2>/dev/null | awk -F': ' '/^Section:/{print $2; exit}')",
    "homepage=$(apt-cache show --no-all-versions \"$pkg\" 2>/dev/null | awk -F': ' '/^Homepage:/{print $2; exit}')",
    "architecture=$(apt-cache show --no-all-versions \"$pkg\" 2>/dev/null | awk -F': ' '/^Architecture:/{print $2; exit}')",
    "download=$(apt-cache show --no-all-versions \"$pkg\" 2>/dev/null | awk -F': ' '/^Size:/{print $2; exit}')",
    "installed_size=$(apt-cache show --no-all-versions \"$pkg\" 2>/dev/null | awk -F': ' '/^Installed-Size:/{print $2*1024; exit}')",
    "depends=$(apt-cache show --no-all-versions \"$pkg\" 2>/dev/null | awk -F': ' '/^Depends:/{print $2; exit}')",
    "present=false; [ -n \"$installed\" ] && present=true",
    "upgradable=false; [ -n \"$installed\" ] && [ \"$candidate\" != \"$installed\" ] && upgradable=true",
    "printf 'META\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0%s\\0' \"$pkg\" \"$candidate\" \"$installed\" \"$description\" \"$section\" \"$present\" \"$upgradable\" \"$homepage\" \"$architecture\" \"${download:-0}\" \"${installed_size:-0}\" \"$depends\"",
    "if [ \"$present\" = true ]; then",
    "  dpkg -L \"$pkg\" 2>/dev/null | grep -E '/(share/applications/[^/]+\\.desktop|bin/[^/]+)$' | while IFS= read -r item; do",
    "    if [[ \"$item\" == *.desktop ]]; then",
    "      id=${item##*/}",
    "      app_name=$(sed -n 's/^Name=//p' \"$item\" | head -n1)",
    "      app_exec=$(sed -n 's/^Exec=//p' \"$item\" | head -n1)",
    "      app_icon=$(sed -n 's/^Icon=//p' \"$item\" | head -n1)",
    "      terminal=$(sed -n 's/^Terminal=//p' \"$item\" | head -n1)",
    "      printf 'LAUNCHER\\0%s\\0%s\\0%s\\0%s\\0%s\\0' \"$id\" \"${app_name:-$pkg}\" \"$app_exec\" \"$app_icon\" \"${terminal:-false}\"",
    "    elif [[ \"$item\" == /usr/bin/* ]] || [[ \"$item\" == /bin/* ]]; then",
    "      printf 'EXEC\\0%s\\0' \"$item\"",
    "    fi",
    "  done",
    "fi"
  ].join("\n");
  const result = await runWslScript(target, script, 20000);
  const fields = result.stdout.split("\0");
  if (!result.ok || fields[0] === "ERROR") {
    throw new Error(fields[1] || result.stderr || "Unable to read package details");
  }
  if (fields[0] !== "META" || fields.length < 13) throw new Error("Incomplete package response");
  const details = {
    name: fields[1],
    version: fields[2],
    installedVersion: fields[3],
    description: fields[4],
    section: fields[5],
    installed: fields[6] === "true",
    upgradable: fields[7] === "true",
    homepage: fields[8],
    architecture: fields[9],
    downloadSize: parseNumber(fields[10]),
    installedSize: parseNumber(fields[11]),
    depends: fields[12],
    launchers: [],
    executables: []
  };
  for (let index = 13; index < fields.length;) {
    if (fields[index] === "LAUNCHER" && index + 5 < fields.length) {
      details.launchers.push({
        id: fields[index + 1],
        name: fields[index + 2],
        exec: fields[index + 3],
        icon: fields[index + 4],
        terminal: fields[index + 5].toLowerCase() === "true"
      });
      index += 6;
    } else if (fields[index] === "EXEC" && index + 1 < fields.length) {
      details.executables.push(fields[index + 1]);
      index += 2;
    } else {
      index += 1;
    }
  }
  return details;
}

function aptActionCommand(action, packageName, simulate = false) {
  const prefix = simulate ? "apt-get -s" : "apt-get";
  const suffix = simulate ? "" : " -y";
  if (action === "install") return `${prefix} install${suffix} -- ${shellQuote(packageName)}`;
  if (action === "remove") return `${prefix} remove${suffix} -- ${shellQuote(packageName)}`;
  if (action === "upgrade") return `${prefix} install${suffix} --only-upgrade -- ${shellQuote(packageName)}`;
  throw new Error("Unsupported package action");
}

async function previewPackageAction(state, distro, action, packageName) {
  if (!state.installed) throw new Error("No WSL distribution connected");
  const target = resolveDistro(state, distro);
  const name = validatePackageName(packageName);
  const command = aptActionCommand(action, name, true);
  const result = await runWslScript(target, command, 30000);
  const raw = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  if (!result.ok && !raw) throw new Error("APT simulation failed");
  const changes = raw.split(/\r?\n/)
    .filter((line) => /^(Inst|Remv|Conf) /.test(line))
    .slice(0, 80);
  const summary = raw.split(/\r?\n/).find((line) =>
    /^\d+ upgraded, \d+ newly installed, \d+ to remove/.test(line)
  ) || (changes.length ? `${changes.length} package operations` : "No package changes are required.");
  return { action, package: name, summary, changes, raw };
}

async function executePackageAction(state, distro, action, packageName) {
  if (!state.installed) throw new Error("No WSL distribution connected");
  const target = resolveDistro(state, distro);
  const name = validatePackageName(packageName);
  const command = [
    "export DEBIAN_FRONTEND=noninteractive",
    aptActionCommand(action, name, false)
  ].join("\n");
  const startedAt = Date.now();
  const result = await runWslScriptAsRoot(target, command, 10 * 60 * 1000);
  return {
    ok: result.ok,
    action,
    package: name,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
    durationMs: Date.now() - startedAt
  };
}

async function launchDesktopApp(state, distro, desktopId) {
  if (!state.installed) throw new Error("No WSL distribution connected");
  if (typeof desktopId !== "string" || !DESKTOP_ID.test(desktopId)) {
    throw new Error("Invalid desktop application id");
  }
  const target = resolveDistro(state, distro);
  return callFiles(target, "launch-app", { id: desktopId });
}

function json(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "http://127.0.0.1:5173"
  });
  res.end(JSON.stringify(body));
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let body = "";
    let bytes = 0;
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      bytes += Buffer.byteLength(chunk);
      if (bytes > limit) {
        reject(new Error("Request body is too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

async function connectedDistro(requested) {
  const state = await getWslState();
  if (!state.installed) throw new Error("No WSL distribution is connected");
  return resolveDistro(state, requested);
}

const files = createFilesRouter({ getDistro: connectedDistro, readBody, json, testHome: process.env.SOLARA_FILES_TEST_HOME });
const containers = createContainersRouter({ getDistro: connectedDistro, readBody, json });
const operations = createOperationsRouter({ getDistro: connectedDistro, readBody, json,
  testHome: process.env.SOLARA_FILES_TEST_HOME, stateDirectory: process.env.SOLARA_RUNTIME_STATE_DIR });
const appKeyring = createApplicationKeyringClient(process.parentPort);
const desktopApps = createEmbeddedAppsRouter({ manager: new EmbeddedApps({ keyringPassword: distro => appKeyring.password(distro) }), getDistro: connectedDistro, readBody, json });

const runtime = createRuntimeRouter({
  port, readBody, json,
  stateDirectory: process.env.SOLARA_RUNTIME_STATE_DIR,
  getDistro: connectedDistro
});
const sourceCandidate = process.env.SOLARA_SOURCE_ROOT || JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).solaraSourcePath || root;
const sourceRoot = existsSync(path.join(sourceCandidate, "src/App.tsx")) ? sourceCandidate : null;
const aiManager = new AiManager({ root: sourceRoot, stateDirectory: process.env.SOLARA_AI_STATE_DIR, testHome: process.env.SOLARA_FILES_TEST_HOME,
  proxy: process.env.SOLARA_AI_PROXY ? JSON.parse(process.env.SOLARA_AI_PROXY) : undefined });
const ai = createAiRouter({ manager: aiManager, getDistro: connectedDistro, readBody, json });

const server = createServer(async (req, res) => {
  if (!req.socket.remoteAddress?.includes("127.0.0.1") && req.socket.remoteAddress !== "::1") {
    res.writeHead(403);
    res.end("Local access only");
    return;
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "http://127.0.0.1:5173",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS"
    });
    res.end();
    return;
  }

  const requestUrl = new URL(req.url, `http://${host}:${port}`);
  if (requestUrl.pathname.startsWith("/api/")) {
    try { checkRuntimeRequest(req, port); }
    catch (error) { json(res, 403, { error: error.message }); return; }
  }
  if (await runtime(req, res, requestUrl)) return;
  if (await files(req, res, requestUrl)) return;
  if (await containers(req, res, requestUrl)) return;
  if (await operations(req, res, requestUrl)) return;
  if (await desktopApps(req, res, requestUrl)) return;
  if (await ai(req, res, requestUrl)) return;

  if (req.method === "GET" && requestUrl.pathname === "/api/health") {
    json(res, 200, { app: "solara-workspace", protocol: 1, version: APP_VERSION, pid: process.pid, features: { codex: true, desktopApps: true, embeddedApps: true, nativeAppNetwork: true, nativeAppKeyring: Boolean(process.parentPort), desktopFiles: true } });
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/status") {
    try {
      json(res, 200, await getStatusPayload());
    } catch (error) {
      json(res, 500, { error: error.message });
    }
    return;
  }

  if (req.method === "GET" && ["/api/projects", "/api/system", "/api/maintenance"].includes(requestUrl.pathname)) {
    try {
      const state = await getWslState();
      const distro = requestUrl.searchParams.get("distro");
      const handlers = {
        "/api/projects": getProjects,
        "/api/system": getSystemDetails,
        "/api/maintenance": getMaintenance
      };
      const payload = await handlers[requestUrl.pathname](state, distro);
      json(res, 200, payload);
    } catch (error) {
      json(res, 500, { error: error.message });
    }
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/packages") {
    try {
      const state = await getWslState();
      const payload = await getPackages(
        state,
        requestUrl.searchParams.get("distro"),
        requestUrl.searchParams.get("mode"),
        requestUrl.searchParams.get("q")
      );
      json(res, 200, payload);
    } catch (error) {
      json(res, 500, { error: error.message });
    }
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/packages/details") {
    try {
      const state = await getWslState();
      const payload = await getPackageDetails(
        state,
        requestUrl.searchParams.get("distro"),
        requestUrl.searchParams.get("name")
      );
      json(res, 200, payload);
    } catch (error) {
      json(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/packages/preview") {
    try {
      const body = JSON.parse(await readBody(req) || "{}");
      const state = await getWslState();
      const payload = await previewPackageAction(
        state,
        body.distro,
        body.action,
        body.package
      );
      json(res, 200, payload);
    } catch (error) {
      json(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/packages/action") {
    try {
      const body = JSON.parse(await readBody(req) || "{}");
      const state = await getWslState();
      const payload = await executePackageAction(
        state,
        body.distro,
        body.action,
        body.package
      );
      json(res, payload.ok ? 200 : 422, payload);
    } catch (error) {
      json(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/apps/launch") {
    try {
      const body = JSON.parse(await readBody(req) || "{}");
      const state = await getWslState();
      const payload = await launchDesktopApp(state, body.distro, body.id);
      json(res, 200, payload);
    } catch (error) {
      json(res, 400, { error: error.message });
    }
    return;
  }


  if (req.method === "POST" && requestUrl.pathname === "/api/command") {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw || "{}");
      if (typeof body.command !== "string" || !body.command.trim()) {
        json(res, 400, { error: "A command is required" });
        return;
      }
      if (body.command.length > 4096) {
        json(res, 400, { error: "Command is too long" });
        return;
      }
      if (body.cwd != null && (typeof body.cwd !== "string" || body.cwd.length > 4096)) {
        json(res, 400, { error: "Invalid working directory" });
        return;
      }
      const result = await executeWslCommand(body.command, body.distro, body.cwd);
      json(res, result.ok ? 200 : 422, result);
    } catch (error) {
      json(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/host/open-settings") {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw || "{}");
      const settings = {
        network: "ms-settings:network-status",
        sound: "ms-settings:sound",
        power: "ms-settings:powersleep"
      };
      const target = settings[body.target];
      if (!target) {
        json(res, 400, { error: "Unsupported settings target" });
        return;
      }
      const child = spawn("cmd.exe", ["/c", "start", "", target], {
        detached: true,
        stdio: "ignore",
        windowsHide: true
      });
      child.unref();
      json(res, 200, { ok: true });
    } catch (error) {
      json(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/wsl/action") {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw || "{}");
      const state = await getWslState();
      if (!state.installed) {
        json(res, 422, { error: "No WSL distribution is installed for this Windows account." });
        return;
      }
      if (body.action === "shutdown") {
        const result = await runFile("wsl.exe", ["--shutdown"], 15000);
        getWslState.invalidate();
        getStatusPayload.invalidate();
        json(res, result.ok ? 200 : 422, {
          ok: result.ok,
          message: result.ok ? "All WSL distributions were shut down." : (result.stderr || result.error)
        });
        return;
      }
      if (body.action === "launch") {
        const target = resolveDistro(state, body.distro);
        const result = await runFile("wsl.exe", ["-d", target, "--", "true"], 15000);
        getWslState.invalidate();
        getStatusPayload.invalidate();
        json(res, result.ok ? 200 : 422, {
          ok: result.ok,
          message: result.ok ? `${target} is running.` : (result.stderr || result.error)
        });
        return;
      }
      json(res, 400, { error: "Unsupported WSL action" });
    } catch (error) {
      json(res, 400, { error: error.message });
    }
    return;
  }

  if (serveDist && (req.method === "GET" || req.method === "HEAD")) {
    serveStaticFile(req, res, dist);
    return;
  }

  json(res, 404, { error: "Not found" });
});

await attachEmbeddedDisplays(server, desktopApps.manager, port);
server.listen(port, host, () => {
  console.log(`Solara local bridge listening on http://${host}:${port}`);
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  appKeyring.dispose();
  const closing = desktopApps.dispose();
  aiManager.dispose();
  runtime.dispose();
  server.close();
  await closing;
  process.exit(0);
}
for (const name of ["SIGINT", "SIGTERM"]) process.once(name, shutdown);
process.parentPort?.on("message", event => {
  if (event.data?.type === "shutdown") shutdown();
  if (event.data?.type === "ai-configure") {
    try { process.parentPort.postMessage({ type: "ai-configured", id: event.data.id, result: aiManager.configure(event.data.input) }); }
    catch { process.parentPort.postMessage({ type: "ai-configured", id: event.data.id, error: "Cannot update API credentials; check the provider, key format, or active task" }); }
  }
});
