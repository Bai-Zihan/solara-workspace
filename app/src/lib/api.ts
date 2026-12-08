import type {
  AptPackageActionResult,
  AptPackageDetails,
  AptPackagePlan,
  AptPackagesPayload,
  ActivitySnapshot,
  BackgroundJob,
  ContainersPayload,
  DirectoryPayload,
  DesktopAppId,
  DesktopAppPlan,
  DesktopAppLaunchResult,
  NativeAppSession,
  FileAction,
  FileActionResult,
  FileSelection,
  FilePreviewPayload,
  MaintenancePayload,
  ProjectsPayload,
  StatusPayload,
  SystemDetailsPayload,
  TerminalSession
} from "../types";
import type { PortsPayload, OperationService, ServiceDetail, ServiceAction, StoragePayload, OperationProject, ProjectOperations } from "../types";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || payload.stderr || "Request failed");
  }
  return payload;
}

export async function getStatus(): Promise<StatusPayload> {
  try {
    return await requestJson<StatusPayload>("/api/status");
  } catch {
    throw new Error("The local system bridge is not running.");
  }
}

export async function runCommand(command: string, distro?: string | null, cwd?: string) {
  const response = await fetch("/api/command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command, distro, cwd })
  });
  const payload = await response.json();
  if (!response.ok && typeof payload.ok !== "boolean") {
    throw new Error(payload.error || "Command failed");
  }
  return payload;
}

export function getProjects(distro?: string | null) {
  return requestJson<ProjectsPayload>(`/api/projects${distro ? `?distro=${encodeURIComponent(distro)}` : ""}`);
}

export function getDirectory(path?: string, distro?: string | null) {
  const params = new URLSearchParams();
  if (path) params.set("path", path);
  if (distro) params.set("distro", distro);
  const query = params.size ? `?${params.toString()}` : "";
  return requestJson<DirectoryPayload>(`/api/files${query}`);
}

export function executeFileAction(
  action: FileAction,
  path: string,
  name?: string,
  distro?: string | null
) {
  return requestJson<FileActionResult>("/api/files/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, path, name, distro })
  });
}

export function openFile(path: string, distro?: string | null) {
  return requestJson<FileActionResult>("/api/files/open", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, distro })
  });
}

export function mutateFiles(input: { action: FileAction; path?: string; name?: string; items?: FileSelection[]; destination?: string }, distro?: string | null) {
  return runtimePost<FileActionResult>("/api/files/action", { ...input, distro });
}

export function mutateTrash(input: { action: "restore" | "delete" | "empty"; ids?: string[]; revision?: string; confirmed?: boolean }, distro?: string | null) {
  return runtimePost<FileActionResult>("/api/files/trash", { ...input, distro });
}

export function getFileInfo(path: string, distro?: string | null) {
  const params = new URLSearchParams({ path });
  if (distro) params.set("distro", distro);
  return requestJson<FilePreviewPayload>(`/api/files/info?${params}`);
}

export function getDesktopDirectory(distro: string) {
  return requestJson<DirectoryPayload>(`/api/files/desktop?distro=${encodeURIComponent(distro)}`);
}

export function ensureDesktopDirectory(distro: string) {
  return runtimePost<FileActionResult>("/api/files/desktop", { distro });
}

export function saveFile(path: string, content: string, version: string, distro?: string | null) {
  return runtimePost<FilePreviewPayload>("/api/files/write", { path, content, version, distro });
}

export function fileContentUrl(path: string, distro?: string | null, download = false) {
  const params = new URLSearchParams({ path });
  if (distro) params.set("distro", distro);
  if (download) params.set("download", "1");
  return `/api/files/content?${params}`;
}

export function getContainers(distro?: string | null, refresh = false) {
  const params = new URLSearchParams();
  if (distro) params.set("distro", distro);
  if (refresh) params.set("refresh", "1");
  return requestJson<ContainersPayload>(`/api/containers?${params}`);
}

export function containerAction(action: "start" | "stop" | "restart" | "logs" | "start-runtime", id: string | undefined, distro?: string | null, confirmed = false) {
  return runtimePost<{ ok?: boolean; text?: string; message?: string }>("/api/containers/action", { action, id, distro, confirmed });
}

export function getSystemDetails(distro?: string | null) {
  return requestJson<SystemDetailsPayload>(`/api/system${distro ? `?distro=${encodeURIComponent(distro)}` : ""}`);
}

export function getMaintenance(distro?: string | null) {
  return requestJson<MaintenancePayload>(`/api/maintenance${distro ? `?distro=${encodeURIComponent(distro)}` : ""}`);
}

export function getPackages(
  mode: "search" | "installed" | "updates",
  query = "",
  distro?: string | null
) {
  const params = new URLSearchParams({ mode });
  if (query) params.set("q", query);
  if (distro) params.set("distro", distro);
  return requestJson<AptPackagesPayload>(`/api/packages?${params.toString()}`);
}

export function getPackageDetails(name: string, distro?: string | null) {
  const params = new URLSearchParams({ name });
  if (distro) params.set("distro", distro);
  return requestJson<AptPackageDetails>(`/api/packages/details?${params.toString()}`);
}

export function previewPackageAction(
  action: "install" | "remove" | "upgrade",
  packageName: string,
  distro?: string | null
) {
  return requestJson<AptPackagePlan>("/api/packages/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, package: packageName, distro })
  });
}

export function executePackageAction(
  action: "install" | "remove" | "upgrade",
  packageName: string,
  distro?: string | null
) {
  return requestJson<AptPackageActionResult>("/api/packages/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, package: packageName, distro })
  });
}

export function launchDesktopApp(id: string, distro?: string | null) {
  return requestJson<{ ok: boolean; message: string }>("/api/apps/launch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, distro })
  });
}

export function openDesktopApplication(id: DesktopAppId, distro: string, path?: string) {
  return requestJson<DesktopAppLaunchResult>("/api/desktop-apps/launch", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, distro, ...(path ? { path } : {}) })
  });
}

export function installDesktopApplication(plan: DesktopAppPlan) {
  return requestJson<{ installed: boolean; provider: string }>("/api/desktop-apps/install", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: plan.id, distro: plan.distro, token: plan.token, confirmed: true })
  });
}

export function getNativeApplications(distro: string) {
  return requestJson<{ sessions: NativeAppSession[] }>(`/api/desktop-apps/sessions?distro=${encodeURIComponent(distro)}`);
}
export function getNativeApplicationState(session: NativeAppSession) {
  return requestJson<{ id: string; state: "running" | "closed"; linkError?: "firefox-required" | "open-failed" | null; networkError?: boolean }>(`/api/desktop-apps/sessions/${encodeURIComponent(session.id)}?distro=${encodeURIComponent(session.distro)}`);
}
export function closeNativeApplication(session: NativeAppSession) {
  return requestJson<{ requested: boolean }>(`/api/desktop-apps/sessions/${encodeURIComponent(session.id)}/close`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ distro: session.distro })
  });
}
export function activateNativeApplication(session: NativeAppSession, window?: string) {
  return requestJson<{ requested: boolean }>(`/api/desktop-apps/sessions/${encodeURIComponent(session.id)}/activate`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ distro: session.distro, ...(window ? { window } : {}) })
  });
}
export function getNativeApplicationWindows(session: NativeAppSession) {
  return requestJson<{ windows: { id: string; title: string }[] }>(`/api/desktop-apps/sessions/${encodeURIComponent(session.id)}/windows?distro=${encodeURIComponent(session.distro)}`);
}

export function openHostSettings(target: "network" | "sound" | "power") {
  return requestJson<{ ok: true }>("/api/host/open-settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target })
  });
}

export function runWslAction(action: "launch" | "shutdown", distro?: string | null) {
  return requestJson<{ ok: boolean; message: string }>("/api/wsl/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, distro })
  });
}

function runtimePost<T>(url: string, body: object) {
  return requestJson<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export function ensureTerminal(input: { clientKey: string; distro: string; cwd?: string; title: string; sessionId?: string }) {
  return runtimePost<TerminalSession>("/api/terminals", input);
}

export function sendTerminalInput(id: string, distro: string, data: string, encoding = "utf8", command = false) {
  return runtimePost<{ ok: boolean }>(`/api/terminals/${id}/input`, { distro, data, encoding, command });
}

export function resizeTerminal(id: string, distro: string, cols: number, rows: number) {
  return runtimePost<{ ok: boolean }>(`/api/terminals/${id}/resize`, { distro, cols, rows });
}

export function endTerminal(id: string, distro: string) {
  return runtimePost<{ ok: boolean }>(`/api/terminals/${id}/end`, { distro });
}

export function getActivity(distro: string) {
  return requestJson<ActivitySnapshot>(`/api/activity?distro=${encodeURIComponent(distro)}`);
}

export function startBackgroundJob(input: { distro: string; command: string; cwd: string; title?: string }) {
  return runtimePost<BackgroundJob>("/api/jobs", input);
}

export function getJobLog(id: string, distro: string) {
  return requestJson<{ job: BackgroundJob; text: string }>(`/api/jobs/${id}/log?distro=${encodeURIComponent(distro)}`);
}

export function signalJob(id: string, distro: string, signal: "TERM" | "KILL") {
  return runtimePost<{ ok: boolean }>(`/api/jobs/${id}/signal`, { distro, signal });
}

export function signalProcess(pid: number, identity: string, distro: string, signal: "TERM" | "KILL") {
  return runtimePost<{ ok: boolean }>("/api/processes/selected/signal", { pid, identity, distro, signal });
}

function operationGet<T>(action: string, distro: string, values: Record<string, string> = {}) {
  return requestJson<T>(`/api/operations/${action}?${new URLSearchParams({ distro, ...values })}`);
}
export const getPorts = (distro: string) => operationGet<PortsPayload>("ports", distro);
export const getServices = (distro: string) => operationGet<{ entries: OperationService[]; checkedAt: number }>("services", distro);
export const getService = (unit: string, distro: string) => operationGet<ServiceDetail>("service", distro, { unit });
export const changeService = (service: ServiceDetail, action: ServiceAction, distro: string) => runtimePost<{ ok: boolean; service: ServiceDetail; stdout: string; stderr: string }>("/api/operations/service-action", { unit: service.name, version: service.version, action, distro, confirmed: true });
export const getStorage = (path: string, distro: string) => operationGet<StoragePayload>("storage", distro, { path });
export const getOperationProjects = (distro: string) => operationGet<{ home: string; projects: OperationProject[]; truncated: boolean }>("projects", distro);
export const getProjectOperations = (path: string, distro: string) => operationGet<ProjectOperations>("project", distro, { path });
export const runProjectOperation = (project: ProjectOperations, action: "script" | "python", name: string, distro: string) => runtimePost<BackgroundJob>("/api/operations/project-start", { path: project.path, version: project.version, action, name, distro, confirmed: true });
