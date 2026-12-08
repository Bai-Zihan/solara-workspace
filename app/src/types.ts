export type WorkspaceTab = "terminal" | "guide" | "tasks";
export type ComposerMode = "shell" | "guided" | "ai";
export type FeatureSurface = "files" | "viewer" | "software" | "containers" | "system" | "maintenance" | "activity" | "operations" | "assistant" | "application";
export type OperationTool = "ports" | "services" | "storage" | "projects";
export interface OperationRequest { id: string; tool?: OperationTool; cwd?: string; query?: string; unit?: string }
export interface AssistantRequest { id: string; cwd?: string; prompt?: string }
export interface ComputerSettingsRequest { id: string; section: "host" }
export type AiProviderId = "account" | "openai" | "deepseek";
export interface AiStatus { provider: AiProviderId; configured: boolean; requiresLogin: boolean; solaraPath?: string; account: { type: string; email?: string; planType?: string } | null; models: { id: string; name: string; isDefault?: boolean }[]; login?: { pending: boolean; success?: boolean; error?: string } | null }
export interface AiItem { id: string; type: "user" | "assistant" | "command" | "files" | "notice"; text?: string; command?: string; cwd?: string; output?: string; status?: string; exitCode?: number | null; changes?: { path: string; diff: string; kind?: { type?: string } }[] }
export interface AiApproval { id: string; type: "command" | "files" | "input"; command?: string; cwd?: string; reason?: string; itemId?: string; questions?: { id: string; header: string; question: string; options?: { label: string; description: string }[] }[] }
export interface AiChat { id: string; provider: AiProviderId; distro: string; cwd: string; mode: "read" | "write"; model: string; state: "idle" | "starting" | "running" | "approval" | "failed" | "interrupted"; items: AiItem[]; approvals: AiApproval[]; version: number; turnId: string | null; diff: string; error: string }
export type WallpaperFit = "cover" | "contain";
export type WallpaperType = "scene" | "image" | "video";

export interface ThemePalette {
  accent: string;
  accentDark: string;
  accentBright: string;
  accentRgb: string;
  panelTintRgb: string;
  isLightWallpaper: boolean;
}

export interface AppearanceState {
  wallpaperId: string;
  wallpaperName: string;
  wallpaperSource: string;
  wallpaperPoster: string;
  wallpaperType: WallpaperType;
  fit: WallpaperFit;
  autoTheme: boolean;
  motionEnabled: boolean;
  palette: ThemePalette;
}

export interface WallpaperRecord {
  id: string;
  name: string;
  dataUrl: string;
  posterUrl: string;
  type: WallpaperType;
  createdAt: number;
  palette: ThemePalette;
  builtin?: boolean;
}

export interface WslState {
  installed: boolean;
  distros: string[];
  defaultDistro: string | null;
  status: string;
  detail: string;
  home?: string;
  user?: string;
  osName?: string;
  kernel?: string;
  systemd?: boolean;
}

export interface HostState {
  networkConnected: boolean;
  networkName: string;
  networkInterface: string;
  audioAvailable: boolean | null;
  audioName: string;
  batteryPresent: boolean;
  batteryPercent: number | null;
  batteryCharging: boolean;
  powerSource: "ac" | "battery" | "unknown";
}

export interface SystemState {
  hostname: string;
  platform: string;
  cpuModel: string;
  cpuCores: number;
  memoryUsed: number;
  memoryTotal: number;
  memoryPercent: number;
  uptime: number;
  cpuPercent: number;
  diskUsed: number;
  diskTotal: number;
  diskPercent: number;
  networkRxRate: number;
  networkTxRate: number;
}

export interface StatusPayload {
  wsl: WslState;
  system: SystemState;
  host: HostState;
}

export type DesktopAppId = "firefox" | "vscode";
export interface DesktopAppRequest { id: DesktopAppId; distro: string; path?: string; key: string }
export interface DesktopAppPlan { token: string; id: DesktopAppId; provider: "linux" | "windows-wsl" | "linux-embedded"; distro: string; packages?: string[] }
export interface NativeAppSession { id: string; app: DesktopAppId; distro: string; state: "running"; token: string; password: string; path?: string; activation?: number; network?: "windows-proxy" | "linux"; credentialStore?: "encrypted" | "unavailable" }
export type NativeAppLinkError = "firefox-required" | "open-failed";
export interface DesktopAppLaunchResult { launched: boolean; provider?: "linux" | "windows-wsl" | "linux-embedded"; plan?: DesktopAppPlan; session?: NativeAppSession; filePath?: string }

export interface TerminalEntry {
  id: number;
  kind: "command" | "output" | "error" | "info";
  text: string;
}

export interface TaskPlan {
  localized?: boolean;
  id: string;
  title: string;
  request: string;
  steps: string[];
  command: string;
  risk: "read" | "write" | "elevated";
  note: string;
}

export interface ProjectEntry {
  name: string;
  path: string;
  kind: "git" | "node" | "python" | "rust" | "go" | "folder";
  sizeBytes: number;
  modifiedAt: number;
}

export interface ProjectsPayload {
  home: string;
  distro: string | null;
  projects: ProjectEntry[];
}

export interface DirectoryEntry {
  name: string;
  path: string;
  type: "directory" | "file" | "symlink" | "other";
  kind: ProjectEntry["kind"] | "file";
  sizeBytes: number;
  modifiedAt: number;
  hidden: boolean;
  isDirectory?: boolean;
  identity?: string;
  trashId?: string;
  originalPath?: string | null;
  trashedAt?: number;
  warning?: string;
}

export interface DirectoryPayload {
  distro: string | null;
  home: string;
  path: string;
  parent: string | null;
  diskTotalBytes: number;
  diskFreeBytes: number;
  entries: DirectoryEntry[];
  writable?: boolean;
  isTrash?: boolean;
  revision?: string;
  truncated?: boolean;
  totalEntries?: number;
  desktop?: boolean;
  exists?: boolean;
}

export type FileAction = "create-folder" | "create-file" | "rename" | "trash" | "copy" | "move";

export interface FileActionResult {
  ok: boolean;
  action?: FileAction | "open";
  path?: string;
  paths?: string[];
  completed?: { source: string; path: string }[];
  message: string;
}

export interface FileSelection { path: string; identity?: string }

export interface FilePreviewPayload {
  name: string;
  path: string;
  kind: "text" | "large-text" | "image" | "audio" | "video" | "pdf" | "binary";
  mime: string;
  sizeBytes: number;
  version: string;
  editable: boolean;
  modifiedAt?: number;
  content: string | null;
}

export interface ContainerEntry {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  ports: string;
}

export interface ContainersPayload {
  available: boolean;
  installed?: boolean;
  provider?: string;
  canStart?: boolean;
  runtime: "docker" | "podman" | null;
  version: string;
  entries: ContainerEntry[];
  message: string;
}

export interface ServiceEntry {
  name: string;
  description: string;
  active: string;
  sub: string;
}

export interface SystemDetailsPayload {
  services: ServiceEntry[];
  failedServices: number;
  hostname: string;
  shell: string;
  user: string;
  home: string;
}

export interface MaintenancePayload {
  installedPackages: number;
  upgradablePackages: number;
  aptCacheBytes: number;
  journalBytes: number;
  failedServices: number;
  lastUpdated: string;
}

export type PackageAction = "install" | "remove" | "upgrade";

export interface AptPackageSummary {
  name: string;
  version: string;
  installedVersion: string;
  description: string;
  section: string;
  installed: boolean;
  upgradable: boolean;
}

export interface DesktopLauncher {
  id: string;
  name: string;
  exec: string;
  icon: string;
  terminal: boolean;
}

export interface AptPackageDetails extends AptPackageSummary {
  homepage: string;
  architecture: string;
  downloadSize: number;
  installedSize: number;
  depends: string;
  launchers: DesktopLauncher[];
  executables: string[];
}

export interface AptPackagesPayload {
  distro: string | null;
  mode: "search" | "installed" | "updates";
  query: string;
  packages: AptPackageSummary[];
}

export interface AptPackagePlan {
  action: PackageAction;
  package: string;
  summary: string;
  changes: string[];
  raw: string;
}

export interface AptPackageActionResult {
  ok: boolean;
  action: PackageAction;
  package: string;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface ShellRequest {
  id: string;
  command: string;
  cwd?: string;
}

export type DesktopWindowKind = "terminal" | "feature";

export interface DesktopWindow {
  id: string;
  kind: DesktopWindowKind;
  title: string;
  distro?: string;
  fileView?: "files" | "recent" | "starred";
  terminalCwd?: string;
  tab?: WorkspaceTab;
  surface?: FeatureSurface;
  path?: string;
  minimized: boolean;
  maximized: boolean;
  layer: number;
  x: number;
  y: number;
  width: number;
  height: number;
  incomingPlan?: TaskPlan | null;
  incomingCommand?: ShellRequest | null;
  terminalSessionId?: string;
  dirty?: boolean;
  operationRequest?: OperationRequest;
  assistantRequest?: AssistantRequest;
  computerSettingsRequest?: ComputerSettingsRequest;
  application?: NativeAppSession;
}

export interface TerminalSession {
  id: string;
  clientKey: string;
  distro: string;
  title: string;
  cwd: string;
  pid: number | null;
  state: "starting" | "running" | "closing" | "exited" | "error";
  exitCode: number | null;
  createdAt: number;
  cols: number;
  rows: number;
  foregroundBusy?: boolean;
}

export interface BackgroundJob {
  id: string;
  title: string;
  command: string;
  cwd: string;
  state: "starting" | "running" | "succeeded" | "failed" | "cancelled" | "interrupted";
  pid: number | null;
  exitCode: number | null;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  logTrimmed?: boolean;
  error?: string;
}

export interface LinuxProcess {
  pid: number;
  parentPid: number;
  identity: string;
  name: string;
  command: string;
  state: string;
  cpuPercent: number;
  memoryBytes: number;
  elapsedSeconds: number;
}

export interface ActivitySnapshot {
  distro: string;
  sessions: TerminalSession[];
  jobs: BackgroundJob[];
  processes: LinuxProcess[];
}

export interface WindowSummary {
  id: string;
  title: string;
  kind: DesktopWindowKind;
  target: WorkspaceTab | FeatureSurface;
  minimized: boolean;
  active: boolean;
  applicationId?: DesktopAppId;
}

export interface PortEntry {
  protocol: string; address: string; port: number; state: string; pids: number[]; processes: LinuxProcess[];
}
export interface PortsPayload { entries: PortEntry[]; warning: string; checkedAt: number }
export interface OperationService {
  name: string; description: string; active: string; sub: string; controllable: boolean; load?: string;
}
export interface ServiceDetail extends OperationService {
  startup: string; pid: number; version: string; logs: string; warning: string;
}
export type ServiceAction = "start" | "stop" | "restart" | "enable" | "disable";
export interface StoragePayload {
  path: string; home: string; totalBytes: number; diskTotalBytes: number; diskFreeBytes: number;
  entries: { name: string; path: string; sizeBytes: number; directory: boolean }[];
  totalEntries: number; partial: boolean; warning: string; checkedAt: number;
}
export interface OperationProject { name: string; path: string; kind: string }
export interface ProjectOperations {
  path: string; name: string; manager: string; managerAvailable: boolean; scripts: { name: string; command: string }[];
  pythonFiles: string[]; pythonAvailable: boolean; version: string;
}
