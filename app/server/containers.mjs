import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { promisify, stripVTControlCharacters } from "node:util";
import { callLinuxHelper } from "./runtime.mjs";

const execute = promisify(execFile);
const source = readFileSync(new URL("./linux_containers.py", import.meta.url), "utf8");
const desktopCli = path.join(process.env.ProgramFiles || "C:/Program Files", "Docker/Docker/resources/bin/docker.exe");
const desktopAvailable = process.platform === "win32" && existsSync(desktopCli);

async function hostCommand(args, timeout = 15_000) {
  try {
    return await execute(desktopCli, args[0] === "desktop" ? args : ["--context", "desktop-linux", ...args], { windowsHide: true, timeout, maxBuffer: 2 * 1024 * 1024, encoding: "utf8" });
  } catch (error) { throw new Error(stripVTControlCharacters(error.stderr || error.message).slice(-4000)); }
}

export function createContainerService() {
  const providers = new Map();
  async function native(distro, action, options = {}) {
    return callLinuxHelper(distro, action, options, source, { timeoutMs: 45_000 });
  }
  async function hostStatus() {
    try {
      const { stdout: version } = await hostCommand(["version", "--format", "{{.Server.Version}}"], 8000);
      const { stdout } = await hostCommand(["ps", "-a", "--no-trunc", "--format", "{{json .}}"]);
      const entries = stdout.trim().split(/\r?\n/).filter(Boolean).map(line => {
        const item = JSON.parse(line);
        return { id: item.ID, name: item.Names, image: item.Image, status: item.Status, state: item.State, ports: item.Ports };
      });
      return { installed: true, available: true, runtime: "docker", version: version.trim(), entries, provider: "Docker Desktop", canStart: false,
        message: "Connected through the Windows bridge. Docker Desktop containers are shared, not isolated per distribution. Ubuntu's native Docker socket is not connected; existing containers remain usable here." };
    } catch (error) {
      return { installed: true, available: false, runtime: "docker", version: "", entries: [], provider: "Docker Desktop", canStart: true, message: error.message };
    }
  }
  async function status(distro, refresh = false) {
    const previous = providers.get(distro);
    if (!refresh && previous?.host && Date.now() - previous.checked < 60_000) return hostStatus();
    const result = await native(distro, "status").catch(error => ({ installed: false, available: false, entries: [], version: "", runtime: null, message: error.message }));
    if (!result.available && desktopAvailable) {
      providers.set(distro, { host: true, checked: Date.now() });
      return hostStatus();
    }
    providers.set(distro, { host: false, checked: Date.now() });
    return result;
  }
  async function action(distro, action, options) {
    if (action === "start-runtime") {
      if (!desktopAvailable || options.confirmed !== true) throw new Error("Starting Docker Desktop requires confirmation");
      await hostCommand(["desktop", "start", "--detach"], 25_000);
      return { ok: true, message: "Docker Desktop is starting. Refresh shortly to check its connection." };
    }
    if (!["logs", "start", "stop", "restart"].includes(action) || !/^[a-f0-9]{12,64}$/.test(options.id || "")) throw new Error("Invalid container action or ID");
    if (action !== "logs" && options.confirmed !== true) throw new Error("Container actions require confirmation");
    if (!providers.has(distro)) await status(distro);
    if (!providers.get(distro)?.host) return native(distro, action, options);
    const args = action === "logs" ? ["logs", "--tail", "200", "--timestamps", options.id]
      : [action, ...(["stop", "restart"].includes(action) ? ["--time", "10"] : []), options.id];
    const result = await hostCommand(args, 35_000);
    return action === "logs" ? { text: stripVTControlCharacters((result.stdout + result.stderr).slice(-512 * 1024)) }
      : { ok: true, message: `Container ${action} completed` };
  }
  return { status, action };
}

export function createContainersRouter({ getDistro, readBody, json }) {
  const service = createContainerService();
  return async (req, res, url) => {
    if (!/^\/api\/containers(?:\/|$)/.test(url.pathname)) return false;
    try {
      if (req.method === "GET" && url.pathname === "/api/containers") {
        const distro = await getDistro(url.searchParams.get("distro"));
        json(res, 200, await service.status(distro, url.searchParams.get("refresh") === "1"));
      } else if (req.method === "POST" && url.pathname === "/api/containers/action") {
        const body = JSON.parse(await readBody(req) || "{}");
        const distro = await getDistro(body.distro);
        json(res, 200, await service.action(distro, body.action, { id: body.id, confirmed: body.confirmed }));
      } else throw new Error("Unknown container endpoint");
    } catch (error) { json(res, 400, { error: error.message }); }
    return true;
  };
}
