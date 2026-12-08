import { t } from "../lib/i18n";
import { lazy, Suspense, useEffect, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import {
  getMaintenance,
  getSystemDetails
} from "../lib/api";
import type {
  AppearanceState,
  AssistantRequest,
  ComputerSettingsRequest,
  DesktopAppId,
  FeatureSurface,
  MaintenancePayload,
  ShellRequest,
  StatusPayload,
  SystemDetailsPayload,
  TaskPlan,
  TerminalSession,
  OperationRequest
} from "../types";
import { Icon } from "./Icon";
import { SoftwareCenter } from "./SoftwareCenter";
import { FileManager } from "./FileManager";
import { FilePreview } from "./FilePreview";
import { OperationsCenter } from "./OperationsCenter";
import { CodexAssistant } from "./CodexAssistant";
import { LanguageSettings } from "./LanguageSettings";
import { SystemMessage } from "./SystemMessage";
import { ContainersView } from "./ContainersView";
import { WallpaperSettings } from "./WallpaperSettings";
import { ActivityMonitor } from "./ActivityMonitor";
import { WindowResizeHandles } from "./WindowResizeHandles";
const FileOpeningSettings = lazy(() => import("./FileOpeningSettings").then(module => ({ default: module.FileOpeningSettings })));
const ComputerControls = lazy(() => import("./ComputerControls").then(module => ({ default: module.ComputerControls })));
import type { ResizeDirection } from "./WindowResizeHandles";

type FeatureData = MaintenancePayload | FeatureSurface;

const surfaceInfo: Record<FeatureSurface, {
  title: string;
  description: string;
  icon: Parameters<typeof Icon>[0]["name"];
}> = {
  application: { title: "Linux application", description: "Native Linux application inside Solara.", icon: "apps" },
  files: {
    title: "Files",
    description: "Browse and manage files in your Linux distribution.",
    icon: "folder"
  },
  viewer: {
    title: "File Preview", description: "Preview media and edit Linux text files.", icon: "document"
  },
  software: {
    title: "Software",
    description: "Search, inspect, install, update, and launch Ubuntu applications.",
    icon: "apps"
  },
  containers: {
    title: "Containers",
    description: "WSL and Docker Desktop workloads with direct controls.",
    icon: "box"
  },
  system: {
    title: "Settings",
    description: "Wallpaper, theme colors, distribution details, and services.",
    icon: "settings"
  },
  maintenance: {
    title: "Packages & maintenance",
    description: "Package updates, caches, logs, and guided cleanup.",
    icon: "package"
  },
  activity: {
    title: "Activity Monitor",
    description: "Persistent shells, background tasks, and Linux processes.",
    icon: "cpu"
  },
  operations: {
    title: "操作中心", description: "常用 Linux 操作的图形界面，不需要记命令。", icon: "book"
  },
  assistant: {
    title: "Codex 助手", description: "账号或 API 登录，在 WSL 中理解项目、执行检查和处理任务。", icon: "spark"
  }
};

function formatBytes(value: number) {
  if (!value) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index > 1 ? 1 : 0)} ${units[index]}`;
}

function makePlan(input: Omit<TaskPlan, "id">): TaskPlan {
  return { ...input, id: crypto.randomUUID(), localized: true };
}

function LoadingState() {
  return <div className="feature-state"><i className="feature-spinner" /><span>{t("Reading WSL data...")}</span></div>;
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="feature-state error">
      <Icon name="shield" />
      <strong>{t("Could not load this view")}</strong>
      <span><SystemMessage text={message} /></span>
      <button onClick={onRetry}>{t("Retry")}</button>
    </div>
  );
}

function SystemDetailsView({
  data,
  status,
  onOpenOperations
}: {
  data: SystemDetailsPayload;
  status: StatusPayload;
  onOpenOperations: (request?: Omit<OperationRequest, "id">) => void;
}) {
  return (
    <div className="feature-section">
      <div className="system-detail-grid">
        <span><small>{t("Distribution")}</small><strong>{status.wsl.osName || status.wsl.defaultDistro}</strong></span>
        <span><small>{t("Kernel")}</small><strong>{status.wsl.kernel || t("Unknown")}</strong></span>
        <span><small>{t("User")}</small><strong>{data.user || t("Unknown")}</strong></span>
        <span><small>{t("Shell")}</small><strong>{data.shell || t("Unknown")}</strong></span>
        <span><small>systemd</small><strong>{status.wsl.systemd ? t("Running") : t("Unavailable")}</strong></span>
        <span><small>{t("Failed services")}</small><strong className={data.failedServices ? "danger-text" : ""}>{data.failedServices}</strong></span>
      </div>
      <div className="section-heading"><strong>{t("Services")}</strong><span>{t("{0} shown", { 0: data.services.length })}</span></div>
      <div className="service-list">
        {data.services.map((service) => {
          const running = service.active === "active";
          return (
            <article className="service-row" key={service.name}>
              <span className={`service-state ${running ? "running" : ""}`} />
              <div><strong>{service.name}</strong><small>{service.description || service.sub}</small></div>
              <span>{t(service.active)} / {t(service.sub)}</span>
              <button onClick={() => onOpenOperations({ tool: "services", unit: service.name })}>{t("Manage")}</button>
            </article>
          );
        })}
        {!data.services.length && <div className="feature-empty">{t("No systemd services were returned.")}</div>}
      </div>
    </div>
  );
}

function SettingsView({
  status,
  onOpenOperations,
  appearance,
  onAppearanceChange,
  refreshToken,
  request,
  visible
}: {
  status: StatusPayload | null;
  onOpenOperations: (request?: Omit<OperationRequest, "id">) => void;
  appearance: AppearanceState;
  onAppearanceChange: (appearance: AppearanceState) => void;
  refreshToken: number;
  request?: ComputerSettingsRequest;
  visible: boolean;
}) {
  const [section, setSection] = useState<"appearance" | "language" | "applications" | "system" | "host">(request?.section || "appearance");
  const [details, setDetails] = useState<SystemDetailsPayload | null>(null);
  const [error, setError] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const distro = status?.wsl.defaultDistro;
  useEffect(() => { if (request) setSection(request.section); }, [request?.id]);

  useEffect(() => {
    if (section !== "system" || !distro) return;
    let active = true;
    setDetails(null);
    setError("");
    getSystemDetails(distro)
      .then((payload) => active && setDetails(payload))
      .catch((reason) => active && setError(reason instanceof Error ? reason.message : "Request failed"));
    return () => { active = false; };
  }, [section, distro, refreshToken, retryKey]);

  return (
    <div className="settings-shell">
      <nav className="settings-navigation" aria-label={t("Settings sections")}>
        <div>
          <small>{t("Personal")}</small>
          <button className={section === "appearance" ? "active" : ""} onClick={() => setSection("appearance")}>
            <Icon name="image" />
            <span><strong>{t("Appearance")}</strong><small>{t("Wallpaper and colors")}</small></span>
          </button>
          <button className={section === "language" ? "active" : ""} onClick={() => setSection("language")}>
            <Icon name="globe" />
            <span><strong>{t("Language")}</strong><small>{t("Interface language")}</small></span>
          </button>
          <button className={section === "applications" ? "active" : ""} onClick={() => setSection("applications")}>
            <Icon name="apps" />
            <span><strong>{t("Default applications")}</strong><small>{t("File opening preferences")}</small></span>
          </button>
        </div>
        <div>
          <small>{t("System")}</small>
          <button className={section === "host" ? "active" : ""} onClick={() => setSection("host")}>
            <Icon name="desktop" />
            <span><strong>{t("Computer controls")}</strong><small>{t("Sound, display, and wireless")}</small></span>
          </button>
          <button className={section === "system" ? "active" : ""} onClick={() => setSection("system")}>
            <Icon name="cpu" />
            <span><strong>{t("Distribution")}</strong><small>{t("Identity and services")}</small></span>
          </button>
        </div>
      </nav>
      <main className="settings-content">
        {section === "host" && <Suspense fallback={<p className="computer-notice">{t("Reading computer controls...")}</p>}><ComputerControls active={visible} /></Suspense>}
        {section === "language" && <LanguageSettings />}
        {section === "applications" && <Suspense fallback={<LoadingState />}><FileOpeningSettings /></Suspense>}
        {section === "appearance" && (
          <WallpaperSettings appearance={appearance} onChange={onAppearanceChange} />
        )}
        {section === "system" && !status && (
          <ErrorState message="The WSL bridge is not connected." onRetry={() => setRetryKey((value) => value + 1)} />
        )}
        {section === "system" && status && !details && !error && <LoadingState />}
        {section === "system" && error && (
          <ErrorState message={error} onRetry={() => setRetryKey((value) => value + 1)} />
        )}
        {section === "system" && status && details && (
          <SystemDetailsView data={details} status={status} onOpenOperations={onOpenOperations} />
        )}
      </main>
    </div>
  );
}

function MaintenanceView({
  data,
  onPlan,
  onOpenOperations,
  onOpenSurface
}: {
  data: MaintenancePayload;
  onPlan: (plan: TaskPlan) => void;
  onOpenOperations: (request?: Omit<OperationRequest, "id">) => void;
  onOpenSurface: (surface: FeatureSurface) => void;
}) {
  return (
    <div className="feature-section">
      <div className="maintenance-grid">
        <span><small>{t("Installed packages")}</small><strong>{data.installedPackages}</strong></span>
        <span><small>{t("Updates available")}</small><strong className={data.upgradablePackages ? "accent-text" : ""}>{data.upgradablePackages}</strong></span>
        <span><small>{t("APT cache")}</small><strong>{formatBytes(data.aptCacheBytes)}</strong></span>
        <span><small>{t("Journal logs")}</small><strong>{formatBytes(data.journalBytes)}</strong></span>
      </div>
      <div className="maintenance-actions">
        <article>
          <div><Icon name="refresh" /><span><strong>{t("Update the distribution")}</strong><small>{t("Refresh repositories and upgrade installed packages.")}</small></span></div>
          <button onClick={() => onOpenSurface("software")}>{t("Open software center")}</button>
        </article>
        <article>
          <div><Icon name="disk" /><span><strong>{t("Disk usage analysis")}</strong><small>{t("Inspect folder sizes, then locate and organize files in the file manager.")}</small></span></div>
          <button onClick={() => onOpenOperations({ tool: "storage" })}>{t("View storage")}</button>
        </article>
        <article>
          <div><Icon name="trash" /><span><strong>{t("Advanced cache cleanup")}</strong><small>{t("Advanced: review the command before removing caches and old logs.")}</small></span></div>
          <button onClick={() => onPlan(makePlan({
            title: "Clean package caches",
            request: "Recover disk space used by package caches and old logs",
            steps: ["Measure current cache use", "Clean apt archives", "Vacuum journal logs", "Measure recovered space"],
            command: "du -sh /var/cache/apt/archives 2>/dev/null; sudo apt-get clean; sudo journalctl --vacuum-time=14d; du -sh /var/cache/apt/archives 2>/dev/null",
            risk: "elevated",
            note: "Deletes cached package files and journal entries older than 14 days."
          }))}>{t("Review cleanup")}</button>
        </article>
      </div>
    </div>
  );
}

export function FeatureWindow({
  surface,
  status,
  minimized,
  maximized,
  focused,
  style,
  onFocus,
  onDragStart,
  onMinimize,
  onToggleMaximize,
  onResizeStart,
  onClose,
  onPlan,
  onCommand,
  initialPath,
  initialView,
  expectedDistro,
  onOpenFileWindow,
  onPreviewFile,
  onDirtyChange,
  onLocationChange,
  appearance,
  onAppearanceChange,
  onAttachTerminal,
  operationRequest,
  assistantRequest,
  computerSettingsRequest,
  onOpenAssistant,
  onOpenOperations,
  onOpenSurface,
  onOpenDesktopApp
}: {
  surface: FeatureSurface;
  status: StatusPayload | null;
  minimized: boolean;
  maximized: boolean;
  focused: boolean;
  style: CSSProperties;
  onFocus: () => void;
  onDragStart: (event: ReactPointerEvent<HTMLElement>) => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onResizeStart: (direction: ResizeDirection, event: ReactPointerEvent<HTMLElement>) => void;
  onClose: () => void;
  onPlan: (plan: TaskPlan) => void;
  onCommand: (request: ShellRequest) => void;
  initialPath?: string;
  initialView?: "files" | "recent" | "starred";
  expectedDistro?: string;
  onOpenFileWindow: (path: string) => void;
  onPreviewFile: (path: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onLocationChange: (path: string, title: string, view?: "files" | "recent" | "starred") => void;
  appearance: AppearanceState;
  onAppearanceChange: (appearance: AppearanceState) => void;
  onAttachTerminal: (session: TerminalSession) => void;
  operationRequest?: OperationRequest;
  assistantRequest?: AssistantRequest;
  computerSettingsRequest?: ComputerSettingsRequest;
  onOpenAssistant: (request?: Omit<AssistantRequest, "id">) => void;
  onOpenDesktopApp: (id: DesktopAppId, path?: string) => void;
  onOpenOperations: (request?: Omit<OperationRequest, "id">) => void;
  onOpenSurface: (surface: FeatureSurface) => void;
}) {
  const [data, setData] = useState<FeatureData | null>(null);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const info = surfaceInfo[surface];
  const foreignDistro = Boolean(expectedDistro && expectedDistro !== status?.wsl.defaultDistro);
  const blocked = surface !== "system" && (!status || foreignDistro);
  const title = surface === "files" && initialPath === "trash:" ? "Trash" : surface === "viewer" ? initialPath?.split("/").at(-1) || info.title : info.title;
  const displayTitle = surface === "viewer" && initialPath ? title : t(title);

  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    if (blocked) return () => { active = false; };
    if (surface !== "maintenance") {
      setData(surface);
      return () => { active = false; };
    }
    getMaintenance(status?.wsl.defaultDistro)
      .then((payload) => active && setData(payload))
      .catch((reason) => active && setError(reason instanceof Error ? reason.message : "Request failed"));
    return () => { active = false; };
  }, [surface, status?.wsl.defaultDistro, refreshKey, blocked]);

  return (
    <section
      className={`feature-window app-window surface-${surface} ${minimized ? "minimized" : ""} ${maximized ? "maximized" : ""} ${focused ? "focused" : ""}`}
      style={style}
      aria-label={displayTitle}
      aria-hidden={minimized}
      onPointerDown={onFocus}
    >
      <header
        className="feature-titlebar window-drag-handle"
        onPointerDown={onDragStart}
        onDoubleClick={(event) => {
          if (!(event.target as HTMLElement).closest("button")) onToggleMaximize();
        }}
      >
        <div><span><Icon name={title === "Trash" ? "trash" : info.icon} /></span><div><strong>{displayTitle}</strong><small>{t(info.description)}</small></div></div>
        <div>
          <button className="icon-button" onClick={() => setRefreshKey((value) => value + 1)} aria-label={t("Refresh view")}><Icon name="refresh" /></button>
          <button className="icon-button" onClick={onMinimize} aria-label={t("Minimize view")}><Icon name="minimize" /></button>
          <button
            className="icon-button"
            onClick={onToggleMaximize}
            aria-label={maximized ? t("Restore view") : t("Maximize to full workspace")}
            title={maximized ? t("Restore view") : t("Maximize to full workspace")}
          >
            <Icon name={maximized ? "windows" : "maximize"} />
          </button>
          <button className="icon-button" onClick={onClose} aria-label={t("Close view")}><Icon name="close" /></button>
        </div>
      </header>
      <div className="feature-body">
        {blocked ? status ? <div className="feature-state"><Icon name="shield" /><span>{t("This window belongs to {0}. The active distribution is {1}; no Linux operations were started.", { 0: expectedDistro, 1: status.wsl.defaultDistro || t("No distribution") })}</span></div> : <LoadingState /> : <>
        {!data && !error && <LoadingState />}
        {error && <ErrorState message={error} onRetry={() => setRefreshKey((value) => value + 1)} />}
        {!blocked && data && surface === "files" && (
          <FileManager
            status={status}
            initialPath={initialPath}
            initialView={initialView}
            refreshToken={refreshKey}
            onOpenWindow={onOpenFileWindow}
            onPreviewFile={onPreviewFile}
            onRunProject={path => onOpenOperations({ tool: "projects", cwd: path })}
            onAskAssistant={path => onOpenAssistant({ cwd: path })}
            onOpenInCode={path => onOpenDesktopApp("vscode", path)}
            onCommand={onCommand}
            onLocationChange={onLocationChange}
          />
        )}
        {!blocked && data && surface === "viewer" && <FilePreview status={status} path={initialPath || ""} refreshToken={refreshKey} onDirtyChange={onDirtyChange} onLocationChange={onLocationChange} onClose={onClose} onOpenInCode={path => onOpenDesktopApp("vscode", path)} />}
        {data && surface === "software" && <SoftwareCenter status={status} onCommand={onCommand} />}
        {data && surface === "containers" && <ContainersView status={status} refreshToken={refreshKey} visible={!minimized} />}
        {data && surface === "system" && (
          <SettingsView
            status={foreignDistro ? null : status}
            onOpenOperations={onOpenOperations}
            appearance={appearance}
            onAppearanceChange={onAppearanceChange}
            refreshToken={refreshKey}
            request={computerSettingsRequest}
            visible={!minimized}
          />
        )}
        {data && surface === "maintenance" && <MaintenanceView data={data as MaintenancePayload} onPlan={onPlan} onOpenOperations={onOpenOperations} onOpenSurface={onOpenSurface} />}
        {data && surface === "activity" && <ActivityMonitor status={status} visible={!minimized} refreshToken={refreshKey} onAttachTerminal={onAttachTerminal} />}
        {data && surface === "operations" && <OperationsCenter key={operationRequest?.id} status={status} request={operationRequest} refreshToken={refreshKey} visible={!minimized} onOpenFiles={onOpenFileWindow} onOpenSurface={onOpenSurface} />}
        {data && surface === "assistant" && <CodexAssistant key={assistantRequest?.id} status={status} request={assistantRequest} onOpenFiles={onOpenFileWindow} />}
        </>}
      </div>
      <WindowResizeHandles disabled={maximized} onResizeStart={onResizeStart} />
    </section>
  );
}
