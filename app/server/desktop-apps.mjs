import { execFile } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { callLinuxHelper } from "./runtime.mjs";

const source = readFileSync(new URL("./linux_apps.py", import.meta.url), "utf8");
const appIds = new Set(["firefox", "vscode"]);
const callApps = (distro, action, options = {}, settings = {}) => callLinuxHelper(distro, action, options, source, settings);

export function findWindowsCode({ platform = process.platform, env = process.env, exists = existsSync, read = file => readFileSync(file, "utf8") } = {}) {
  if (platform !== "win32") return null;
  const roots = [env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, "Programs"),
    env.USERPROFILE && path.win32.join(env.USERPROFILE, "AppData", "Local", "Programs"), env.ProgramFiles, env["ProgramFiles(x86)"]].filter(Boolean);
  const candidates = roots.flatMap(root => [path.win32.join(root, "Microsoft VS Code", "Code.exe"), path.win32.join(root, "Microsoft VS Code Insiders", "Code - Insiders.exe")]);
  for (const directory of (env.PATH || env.Path || "").split(";").map(value => value.replace(/^"|"$/g, "")).filter(value => path.win32.isAbsolute(value))) for (const root of [directory, path.win32.dirname(directory)]) {
    candidates.push(path.win32.join(root, "Code.exe"), path.win32.join(root, "Code - Insiders.exe"));
  }
  for (const executable of new Set(candidates)) {
    const base = path.win32.dirname(executable);
    try {
      if (!exists(executable)) continue;
      let version;
      try { version = /^VERSIONFOLDER="([a-f0-9]{8,40})"\r?$/m.exec(read(path.win32.join(base, "bin", executable.endsWith("Code.exe") ? "code" : "code-insiders")))?.[1]; } catch {}
      for (const resourceBase of [...(version ? [path.win32.join(base, version)] : []), base]) {
        const cli = path.win32.join(resourceBase, "resources", "app", "out", "cli.js");
        if (!exists(cli)) continue;
        const product = JSON.parse(read(path.win32.join(resourceBase, "resources", "app", "product.json")));
        if (!["code", "code-insiders"].includes(product.applicationName)) continue;
        return { executable, cli };
      }
    } catch { /* A missing or unrelated executable is not a Code installation. */ }
  }
  return null;
}

export function runCodeCli(code, args, timeout = 30_000) {
  return new Promise((resolve, reject) => execFile(code.executable, [code.cli, ...args], {
    windowsHide: true, shell: false, cwd: path.win32.dirname(code.executable),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, timeout, maxBuffer: 1024 * 1024, encoding: "utf8"
  }, (error, stdout) => error ? reject(new Error("VS Code could not complete this operation. Check its installation and network access.")) : resolve(stdout)));
}

function validRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || !appIds.has(input.id)
    || Object.keys(input).some(key => !["id", "path", "distro", "token", "confirmed"].includes(key))) throw new Error("Invalid desktop application request.");
  if (input.path !== undefined && (typeof input.path !== "string" || !input.path || input.path.length > 4096 || /[\x00-\x1f]/.test(input.path))) throw new Error("Choose a valid Linux file or folder.");
}

export class DesktopApps {
  constructor({ linux = callApps, detectCode = findWindowsCode, cli = runCodeCli, now = Date.now } = {}) {
    Object.assign(this, { linux, detectCode, cli, now });
    this.plans = new Map(); this.installing = new Set();
  }

  async inspect(distro, includeCode = true) {
    const code = includeCode ? this.detectCode() : null;
    const linux = await this.linux(distro, "status");
    let extension = false;
    if (code) extension = (await this.cli(code, ["--list-extensions"])).split(/\r?\n/).some(line => line.trim().toLowerCase() === "ms-vscode-remote.remote-wsl");
    return { code, linux, extension };
  }

  async state(distro) {
    const { code, linux, extension } = await this.inspect(distro);
    return { distro, wslg: linux.wslg, apps: [
      { id: "firefox", installed: Boolean(linux.firefox), provider: "linux", canInstall: linux.canInstall },
      { id: "vscode", installed: Boolean(code || linux.vscode), provider: code ? "windows-wsl" : "linux", needsWslSupport: Boolean(code && !extension), canInstall: Boolean(code || linux.canInstall) }
    ] };
  }

  async launch(distro, input) {
    validRequest(input);
    const state = await this.inspect(distro, input.id === "vscode");
    const provider = input.id === "vscode" && state.code ? "windows-wsl" : "linux";
    const target = input.id === "vscode" ? await this.linux(distro, "path", { path: input.path || "~" }) : null;
    if (provider === "linux" && !state.linux.wslg) throw new Error("WSLg is not ready. Linux graphical applications need WSLg.");
    const needsInstall = provider === "windows-wsl" ? !state.extension : !state.linux[input.id];
    if (needsInstall) {
      if (provider === "linux" && !state.linux.canInstall) throw new Error("Automatic application installation currently supports Ubuntu and Debian with APT.");
      for (const [token, plan] of this.plans) if (plan.expires <= this.now()) this.plans.delete(token);
      if (this.plans.size >= 40) throw new Error("Too many application setup requests. Close an older request and retry.");
      const token = randomUUID();
      this.plans.set(token, { distro, id: input.id, provider, expires: this.now() + 10 * 60_000 });
      return { launched: false, plan: { token, id: input.id, provider, distro } };
    }
    if (provider === "windows-wsl") await this.cli(state.code, ["--new-window", "--remote", "wsl+" + distro, target.path]);
    else await this.linux(distro, "launch", { id: input.id, ...(target ? { path: target.path } : {}) });
    return { launched: true, provider };
  }

  async install(distro, input) {
    validRequest(input);
    const plan = this.plans.get(input.token);
    if (input.confirmed !== true || !plan || plan.distro !== distro || plan.id !== input.id || plan.expires <= this.now()) throw new Error("Application installation requires a fresh confirmation.");
    const key = distro + ":" + input.id;
    if (this.installing.has(key)) throw new Error("This application is already being installed. Wait for it to finish.");
    this.plans.delete(input.token); this.installing.add(key);
    try {
      const state = await this.inspect(distro, input.id === "vscode");
      const provider = input.id === "vscode" && state.code ? "windows-wsl" : "linux";
      if (provider !== plan.provider) throw new Error("Application availability changed. Close this dialog and open the application again.");
      if (provider === "windows-wsl") {
        if (!state.extension) await this.cli(state.code, ["--install-extension", "ms-vscode-remote.remote-wsl"], 180_000);
        const next = await this.inspect(distro);
        if (!next.extension) throw new Error("VS Code WSL support was not installed. Check network access and retry.");
      } else await this.linux(distro, "install", { id: input.id, confirmed: true }, { linuxUser: "root", timeoutMs: 0 });
      return { installed: true, provider };
    } finally { this.installing.delete(key); }
  }
}

export function createDesktopAppsRouter({ getDistro, readBody, json, manager = new DesktopApps() }) {
  return async (req, res, url) => {
    if (!/^\/api\/desktop-apps(?:\/|$)/.test(url.pathname)) return false;
    try {
      if (req.method === "GET" && url.pathname === "/api/desktop-apps") {
        json(res, 200, await manager.state(await getDistro(url.searchParams.get("distro"))));
      } else if (req.method === "POST" && ["/api/desktop-apps/launch", "/api/desktop-apps/install"].includes(url.pathname)) {
        const body = JSON.parse(await readBody(req) || "{}"); validRequest(body);
        const distro = await getDistro(body.distro);
        json(res, 200, await manager[url.pathname.endsWith("/install") ? "install" : "launch"](distro, body));
      } else throw new Error("Unknown desktop application operation.");
    } catch (error) { json(res, 400, { error: error.message }); }
    return true;
  };
}
