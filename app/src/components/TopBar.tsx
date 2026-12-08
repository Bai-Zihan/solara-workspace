import { getLocale, t } from "../lib/i18n";
import { SystemMessage } from "./SystemMessage";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type {
  FeatureSurface,
  StatusPayload,
  WindowSummary,
  WorkspaceTab,
  DesktopAppId
} from "../types";
import { runWslAction } from "../lib/api";
import { useFullscreen } from "../lib/host-controls";
import { removeWorkspace, useSavedWorkspaces, type SavedWorkspace } from "../lib/workbench";
import { Icon } from "./Icon";
import { LauncherIcon, type LauncherName } from "./LauncherIcon";
const ComputerControls = lazy(() => import("./ComputerControls").then(module => ({ default: module.ComputerControls })));

type TopbarMenu = "workspaces" | "applications" | "calendar" | "system" | null;

const applications: Array<{
  label: string;
  description: string;
  icon: LauncherName;
  tab?: WorkspaceTab;
  surface?: FeatureSurface;
  external?: DesktopAppId;
}> = [
  { label: "Terminal", description: "Linux shell and command composer", icon: "terminal", tab: "terminal" },
  { label: "操作中心", description: "常用 Linux 操作的图形界面", icon: "book", surface: "operations" },
  { label: "Codex 助手", description: "登录账号或 API，在 WSL 中协助处理项目", icon: "spark", surface: "assistant" },
  { label: "Files", description: "Browse and manage Linux files", icon: "folder", surface: "files" },
  { label: "Firefox", description: "Browse the web with Linux Firefox", icon: "browser", external: "firefox" },
  { label: "VS Code", description: "Open Linux VS Code inside Solara", icon: "editor", external: "vscode" },
  { label: "Software", description: "Install and launch Ubuntu applications", icon: "apps", surface: "software" },
  { label: "Containers", description: "Manage Docker or Podman", icon: "box", surface: "containers" },
  { label: "Maintenance", description: "Updates, caches, and package health", icon: "package", surface: "maintenance" },
  { label: "Settings", description: "Wallpaper, colors, and distribution health", icon: "settings", surface: "system" },
  { label: "Activity Monitor", description: "Background tasks, terminals, and processes", icon: "activity", surface: "activity" }
];

function formatTime(date: Date) {
  return new Intl.DateTimeFormat(getLocale(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);
}

function targetIcon(target: WindowSummary["target"]) {
  const icons: Record<WindowSummary["target"], Parameters<typeof Icon>[0]["name"]> = {
    application: "apps",
    terminal: "terminal",
    guide: "book",
    tasks: "spark",
    files: "folder",
    software: "apps",
    containers: "box",
    system: "settings",
    maintenance: "package",
    activity: "cpu",
    viewer: "document",
    operations: "book",
    assistant: "spark"
  };
  return icons[target];
}

function CalendarPanel({ now }: { now: Date }) {
  const locale = getLocale();
  const calendar = useMemo(() => {
    const year = now.getFullYear();
    const month = now.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();
    return {
      title: new Intl.DateTimeFormat(locale, { year: "numeric", month: "long" }).format(now),
      days: [
        ...Array.from({ length: firstDay }, () => null),
        ...Array.from({ length: totalDays }, (_, index) => index + 1)
      ]
    };
  }, [now, locale]);

  return (
    <div className="topbar-panel calendar-panel">
      <div className="panel-heading">
        <span><Icon name="calendar" /></span>
        <div>
          <strong>{new Intl.DateTimeFormat(locale, { weekday: "long" }).format(now)}</strong>
          <small>{new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", day: "numeric" }).format(now)}</small>
        </div>
      </div>
      <div className="calendar-title">{calendar.title}</div>
      <div className="calendar-grid calendar-weekdays">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day}>{t(day)}</span>)}
      </div>
      <div className="calendar-grid">
        {calendar.days.map((day, index) => (
          <span
            key={`${day ?? "empty"}-${index}`}
            className={day === now.getDate() ? "today" : ""}
          >
            {day}
          </span>
        ))}
      </div>
    </div>
  );
}

export function TopBar({
  status,
  windows,
  onOpenTab,
  onNewTerminal,
  onOpenSurface,
  onOpenComputerSettings,
  onOpenDesktopApp,
  onFocusWindow,
  onShowDesktop,
  onRefresh,
  onSaveWorkspace,
  onRestoreWorkspace
}: {
  status: StatusPayload | null;
  windows: WindowSummary[];
  onOpenTab: (tab: WorkspaceTab) => void;
  onNewTerminal: () => void;
  onOpenSurface: (surface: FeatureSurface) => void;
  onOpenComputerSettings: () => void;
  onOpenDesktopApp: (id: DesktopAppId, path?: string) => void;
  onFocusWindow: (id: string) => void;
  onShowDesktop: () => void;
  onRefresh: () => void;
  onSaveWorkspace: (name: string) => void;
  onRestoreWorkspace: (layout: SavedWorkspace) => void;
}) {
  const [now, setNow] = useState(new Date());
  const [menu, setMenu] = useState<TopbarMenu>(null);
  const [systemMessage, setSystemMessage] = useState("");
  const [systemBusy, setSystemBusy] = useState(false);
  const full = useFullscreen();
  const rootRef = useRef<HTMLElement>(null);
  const layouts = useSavedWorkspaces();
  const [savingWorkspace, setSavingWorkspace] = useState(false), [workspaceName, setWorkspaceName] = useState(""), [workspaceMessage, setWorkspaceMessage] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (savingWorkspace && menu === "workspaces") nameInput.current?.focus(); }, [savingWorkspace, menu]);

  function saveLayout() {
    try { onSaveWorkspace(workspaceName); setWorkspaceMessage("Workspace saved"); setSavingWorkspace(false); setWorkspaceName(""); }
    catch (error) { setWorkspaceMessage(error instanceof Error && ["Enter a workspace name of 1 to 64 characters", "Remove an older workspace before saving another", "A workspace with this name already exists", "Connect a WSL distribution first"].includes(error.message) ? error.message : "Could not save workspace data"); }
  }
  function deleteLayout(id: string) {
    if (!window.confirm(t("Delete this saved workspace? Open windows and Linux files will not be changed."))) return;
    try { removeWorkspace(id); setWorkspaceMessage(""); } catch { setWorkspaceMessage("Could not save workspace data"); }
  }

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setMenu(null);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenu(null);
    }
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  function toggle(nextMenu: Exclude<TopbarMenu, null>) {
    setMenu((current) => current === nextMenu ? null : nextMenu);
  }

  function toggleSystem() {
    setSystemMessage("");
    toggle("system");
  }

  function run(action: () => void) {
    action();
    setMenu(null);
  }

  async function controlWsl(action: "launch" | "shutdown") {
    if (action === "shutdown" && !window.confirm(t("Shut down WSL? Running Linux terminals and services will be interrupted."))) return;
    setSystemBusy(true);
    setSystemMessage("");
    try {
      const result = await runWslAction(action, status?.wsl.defaultDistro);
      setSystemMessage(result.message);
      window.setTimeout(onRefresh, 700);
    } catch (error) {
      setSystemMessage(error instanceof Error ? error.message : "WSL action failed.");
    } finally {
      setSystemBusy(false);
    }
  }

  const host = status?.host;
  const networkStatus = host?.networkConnected ? host.networkName || t("Network connected") : t("Network unavailable");
  const audioStatus = host?.audioName || t("Audio settings");
  const powerStatus = host?.batteryPresent ? t("{0}% battery", { 0: host.batteryPercent ?? 0 }) : t("AC power");
  return (
    <header className="topbar" ref={rootRef}>
      <div className="topbar-left">
        <button className="brand topbar-trigger" onClick={() => toggle("applications")} aria-expanded={menu === "applications"}>
          <span className="brand-mark"><Icon name="apps" /></span>
          <strong>Solara</strong>
        </button>
        <button className={`topbar-trigger text-trigger workspace-trigger ${menu === "workspaces" ? "active" : ""}`} onClick={() => toggle("workspaces")}>{t("Workspaces")}</button>
        <button className={`topbar-trigger text-trigger ${menu === "applications" ? "active" : ""}`} onClick={() => toggle("applications")}>{t("Applications")}</button>
        {menu === "workspaces" && (
          <div className="topbar-panel workspaces-panel">
            <div className="panel-heading compact">
              <span><Icon name="windows" /></span>
              <div><strong>{t("Current workspace")}</strong><small>{t("{0} open windows", { 0: windows.length })}</small></div>
            </div>
            <div className="workspace-window-list">
              {windows.map((item) => (
                <button key={item.id} className={item.active ? "active" : ""} onClick={() => run(() => onFocusWindow(item.id))}>
                  <span><Icon name={targetIcon(item.target)} /></span>
                  <div><strong>{item.title}</strong><small>{item.minimized ? t("Minimized") : item.active ? t("Focused") : t("Open")}</small></div>
                  <i />
                </button>
              ))}
              {!windows.length && <div className="topbar-empty">{t("No open windows")}</div>}
            </div>
            <div className="panel-actions">
              <button onClick={() => run(onNewTerminal)}><Icon name="plus" />{t("New terminal")}</button>
              <button onClick={() => run(onShowDesktop)}><Icon name="minimize" />{t("Show desktop")}</button>
            </div>
            <div className="saved-workspaces">
              <div className="saved-workspaces-heading"><strong>{t("Saved workspaces")}</strong><button disabled={!status?.wsl.defaultDistro} onClick={() => { setSavingWorkspace(value => !value); setWorkspaceMessage(""); }}>{t("Save window layout")}</button></div>
              {savingWorkspace && <form className="workspace-save-form" onSubmit={event => { event.preventDefault(); saveLayout(); }}>
                <input ref={nameInput} aria-label={t("Workspace name")} placeholder={t("Workspace name")} value={workspaceName} maxLength={64} onChange={event => setWorkspaceName(event.target.value)} />
                <button type="submit" disabled={!workspaceName.trim()}>{t("Save")}</button><button type="button" onClick={() => setSavingWorkspace(false)}>{t("Cancel")}</button>
              </form>}
              <p>{t("Windows and folders are restored, not commands or AI conversations. Existing work stays open.")}</p>
              <div className="saved-workspace-list">
                {layouts.map(layout => <div className="saved-workspace-row" key={layout.id}>
                  <button disabled={layout.distro !== status?.wsl.defaultDistro} aria-label={t("Restore workspace") + ": " + layout.name} title={layout.distro === status?.wsl.defaultDistro ? t("Restore workspace") : t("This workspace belongs to another distribution. Switch the active distribution before restoring it.")} onClick={() => run(() => onRestoreWorkspace(layout))}><Icon name="windows" /><span><strong data-i18n-content="name">{layout.name}</strong><small>{layout.distro} · {t("{0} open windows", { 0: layout.windows.length })}</small></span></button>
                  <button aria-label={t("Delete saved workspace") + ": " + layout.name} title={t("Delete saved workspace")} onClick={() => deleteLayout(layout.id)}><Icon name="trash" /></button>
                </div>)}
                {!layouts.length && <div className="topbar-empty">{t("No saved workspaces")}</div>}
              </div>
              {workspaceMessage && <div className="workspace-message" role="status"><SystemMessage text={workspaceMessage} kind="status" /></div>}
            </div>
          </div>
        )}
        {menu === "applications" && (
          <div className="topbar-panel applications-panel">
            <div className="application-menu-heading">
              <div><strong>{t("Applications")}</strong><small>{t("Open tools in independent windows")}</small></div>
              <button onClick={() => run(onNewTerminal)}><Icon name="plus" />{t("New terminal")}</button>
            </div>
            <div className="application-grid">
              {applications.map((application) => (
                <button
                  key={application.label}
                  onClick={() => run(() => application.external ? onOpenDesktopApp(application.external) : application.tab
                    ? onOpenTab(application.tab)
                    : application.surface && onOpenSurface(application.surface))}
                >
                  <LauncherIcon icon={application.icon} compact />
                  <div><strong>{t(application.label)}</strong><small>{t(application.description)}</small></div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <button className={`topbar-time topbar-trigger ${menu === "calendar" ? "active" : ""}`} onClick={() => toggle("calendar")}>
        {formatTime(now)}
      </button>
      {menu === "calendar" && <CalendarPanel now={now} />}

      <div className="system-icons">
        <button className="status-button" disabled={!full.available} onClick={() => void full.toggle()}
          aria-label={t(full.fullscreen ? "Exit fullscreen" : "Enter fullscreen")} title={t(full.fullscreen ? "Exit fullscreen (F11)" : "Enter fullscreen (F11)")}>
          <Icon name={full.fullscreen ? "fullscreen-exit" : "fullscreen"} />
        </button>
        <button
          className={`status-button quick-settings-trigger ${menu === "system" ? "active" : ""}`}
          onClick={toggleSystem}
          aria-label={t("Quick settings")}
          aria-description={[networkStatus, audioStatus, powerStatus].join("; ")}
          aria-expanded={menu === "system"}
          aria-controls="quick-settings-panel"
          title={t("Quick settings")}
        >
          <span className={`status-indicator network-status ${host?.networkConnected ? "online" : "offline"}`} title={networkStatus} aria-hidden="true"><Icon name="wifi" /></span>
          <span className="status-indicator audio-status" title={audioStatus} aria-hidden="true"><Icon name="volume" /></span>
          <span className="status-indicator battery-status" title={powerStatus} aria-hidden="true"><Icon name="battery" /><span className="battery-value">{host?.batteryPresent ? `${host.batteryPercent ?? 0}%` : t("AC")}</span></span>
          <Icon name="chevron" className="quick-settings-chevron" aria-hidden="true" />
        </button>
        {menu === "system" && (
          <div className="topbar-panel system-panel" id="quick-settings-panel">
            <Suspense fallback={<p className="computer-notice">{t("Reading computer controls...")}</p>}><ComputerControls compact onOpenSettings={() => run(onOpenComputerSettings)} /></Suspense>
            <div className="system-menu-actions">
              <button
                disabled={systemBusy || !status?.wsl.installed}
                onClick={() => void controlWsl("launch")}
              ><Icon name="play" />{t("Launch")} {status?.wsl.defaultDistro || "WSL"}</button>
              <button
                disabled={systemBusy || !status?.wsl.installed}
                onClick={() => void controlWsl("shutdown")}
              ><Icon name="power" />{t("Shut down WSL")}</button>
              <button disabled={systemBusy} onClick={onRefresh}><Icon name="refresh" />{t("Refresh real status")}</button>
            </div>
            {systemMessage && <div className="system-action-message"><SystemMessage text={systemMessage} kind="status" /></div>}
            {full.error && <div className="system-action-message"><SystemMessage text={full.error} /></div>}
          </div>
        )}
      </div>
    </header>
  );
}
