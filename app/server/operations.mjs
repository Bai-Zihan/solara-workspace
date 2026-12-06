import { readFileSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";
import { callLinuxHelper, callLinuxRuntime } from "./runtime.mjs";

const source = readFileSync(new URL("./linux_operations.py", import.meta.url), "utf8");
export const callOperations = (distro, action, options = {}, settings = {}) => callLinuxHelper(distro, action, options, source, settings);

export function createOperationsRouter({ getDistro, readBody, json, testHome, stateDirectory }) {
  const changingServices = new Set();
  return async (req, res, url) => {
    if (!url.pathname.startsWith("/api/operations/")) return false;
    try {
      const read = req.method === "GET";
      const body = read ? {} : JSON.parse(await readBody(req) || "{}");
      const distro = await getDistro(read ? url.searchParams.get("distro") : body.distro);
      const action = url.pathname.slice("/api/operations/".length);
      const options = testHome ? { testHome } : {};
      let result;
      if (read) {
        if (!["ports", "services", "service", "storage", "projects", "project"].includes(action)) throw new Error("Unknown operation");
        options.path = url.searchParams.get("path");
        options.unit = url.searchParams.get("unit");
        result = await callOperations(distro, action, options, { timeoutMs: action === "storage" ? 35_000 : 30_000 });
        if (action === "ports") {
          const processes = await callLinuxRuntime(distro, "processes");
          const byPid = new Map(processes.map(process => [process.pid, process]));
          result.entries = result.entries.map(entry => ({ ...entry, processes: entry.pids.map(pid => byPid.get(pid)).filter(Boolean) }));
        }
      } else if (req.method === "POST" && action === "service-action") {
        const key = `${distro}:${body.unit}`;
        if (changingServices.has(key)) throw new Error("This service already has an operation in progress. Wait and refresh its state");
        changingServices.add(key);
        try { result = await callOperations(distro, action, { unit: body.unit, action: body.action, version: body.version, confirmed: body.confirmed }, { linuxUser: "root", timeoutMs: 60_000 }); }
        finally { changingServices.delete(key); }
        if (result.service) result.service.logs = stripVTControlCharacters(result.service.logs);
      } else if (req.method === "POST" && action === "project-start") {
        const command = await callOperations(distro, "project-command", { ...options, path: body.path, action: body.action, name: body.name, version: body.version, confirmed: body.confirmed });
        result = await callLinuxRuntime(distro, "job-start", { ...command, ...(stateDirectory ? { stateDirectory } : {}) });
      } else throw new Error("Unknown operation");
      if (action === "service") result.logs = stripVTControlCharacters(result.logs);
      json(res, 200, result);
    } catch (error) { json(res, 400, { error: error.message }); }
    return true;
  };
}
