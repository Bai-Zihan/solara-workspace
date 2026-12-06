import { getLocale, t } from "../lib/i18n";
import { SystemMessage } from "./SystemMessage";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  FeatureSurface,
  StatusPayload,
  WindowSummary,
  WorkspaceTab
} from "../types";
import { openHostSettings, runWslAction } from "../lib/api";
import { removeWorkspace, useSavedWorkspaces, type SavedWorkspace } from "../lib/workbench";
import { Icon } from "./Icon";
import { LauncherIcon, type LauncherName } from "./LauncherIcon";

type TopbarMenu = "workspaces" | "applications" | "calendar" | "system" | null;
type SystemSection = "network" | "audio" | "power";

const applications: Array<{
  label: string;
  description: string;
  icon: LauncherName;
  tab?: WorkspaceTab;
  surface?: FeatureSurface;
}> = [
  { label: "Terminal", description: "Linux shell and command composer", icon: "terminal", tab: "terminal" },
  { label: "操作中心", description: "常用 Linux 操作的图形界面", icon: "book", surface: "operations" },
  { label: "Codex 助手", description: "登录账号或 API，在 WSL 中协助处理项目", icon: "spark", surface: "assistant" },
  { label: "Files", description: "Browse and manage Linux files", icon: "folder", surface: "files" },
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
  onFocusWindow: (id: string) => void;
  onShowDesktop: () => void;
  onRefresh: () => void;
  onSaveWorkspace: (name: string) => void;
  onRestoreWorkspace: (layout: SavedWorkspace) => void;
}) {
  const [now, setNow] = useState(new Date());
  const [menu, setMenu] = useState<TopbarMenu>(null);
  const [systemSection, setSystemSection] = useState<SystemSection>("network");
  const [systemMessage, setSystemMessage] = useState("");
  const [systemBusy, setSystemBusy] = useState(false);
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

  function toggleSystem(section: SystemSection) {
    setSystemSection(section);
    setSystemMessage("");
    setMenu((current) => current === "system" && systemSection === section ? null : "system");
  }

  function run(action: () => void) {
    action();
    setMenu(null);
  }

  async function openSettings(target: "network" | "sound" | "power") {
    setSystemBusy(true);
    setSystemMessage("");
    try {
      await openHostSettings(target);
      setSystemMessage("Windows settings opened.");
    } catch (error) {
      setSystemMessage(error instanceof Error ? error.message : "Could not open Windows settings.");
    } finally {
      setSystemBusy(false);
    }
  }

  async function controlWsl(action: "launch" | "shutdown") {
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
  const sectionHeading = systemSection === "network"
    ? {
      icon: "wifi" as const,
      title: host?.networkConnected ? host.networkName || t("Network connected") : t("Network unavailable"),
      detail: host?.networkConnected ? host.networkInterface || t("Windows host network") : t("No active host interface detected")
    }
    : systemSection === "audio"
      ? {
        icon: "volume" as const,
        title: host?.audioAvailable ? t("Audio device ready") : t("Audio status unavailable"),
        detail: host?.audioName || t("Open Windows sound settings to manage output")
      }
      : {
        icon: "power" as const,
        title: host?.batteryPresent
          ? t("{0}% battery{1}", { 0: host.batteryPercent ?? 0, 1: host.batteryCharging ? t(" · charging") : "" })
          : t("AC power"),
        detail: status?.wsl.installed
          ? t("{0} WSL controls", { 0: status.wsl.defaultDistro })
          : t("No WSL distribution installed for this account")
      };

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
                  onClick={() => run(() => application.tab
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
        <button
          className={`status-button ${systemSection === "network" && menu === "system" ? "active" : ""} ${host?.networkConnected ? "online" : "offline"}`}
          onClick={() => toggleSystem("network")}
          aria-label={t("Network status")}
          title={host?.networkConnected ? host.networkName || t("Network connected") : t("Network unavailable")}
        >
          <Icon name="wifi" />
        </button>
        <button
          className={`status-button ${systemSection === "audio" && menu === "system" ? "active" : ""}`}
          onClick={() => toggleSystem("audio")}
          aria-label={t("Audio status")}
          title={host?.audioName || t("Audio settings")}
        >
          <Icon name="volume" />
        </button>
        <button
          className={`status-button battery-status ${systemSection === "power" && menu === "system" ? "active" : ""}`}
          onClick={() => toggleSystem("power")}
          aria-label={t("Power status")}
          title={host?.batteryPresent ? t("{0}% battery", { 0: host.batteryPercent ?? 0 }) : t("AC power")}
        >
          <Icon name="battery" />
          <span>{host?.batteryPresent ? `${host.batteryPercent ?? 0}%` : t("AC")}</span>
        </button>
        <button
          className={`status-button ${systemSection === "power" && menu === "system" ? "active" : ""}`}
          onClick={() => toggleSystem("power")}
          aria-label={t("WSL power controls")}
          title={t("WSL power controls")}
        >
          <Icon name="power" />
        </button>
        {menu === "system" && (
          <div className="topbar-panel system-panel">
            <div className="panel-heading">
              <span className={systemSection === "network" && host?.networkConnected ? "online" : ""}>
                <Icon name={sectionHeading.icon} />
              </span>
              <div>
                <strong>{sectionHeading.title}</strong>
                <small>{sectionHeading.detail}</small>
              </div>
            </div>
            <div className="host-status-grid">
              <button className={host?.networkConnected ? "enabled" : ""} onClick={() => toggleSystem("network")}>
                <Icon name="wifi" />
                <span><strong>{t("Network")}</strong><small>{host?.networkConnected ? host.networkName || t("Connected") : t("Offline")}</small></span>
              </button>
              <button className={host?.audioAvailable ? "enabled" : ""} onClick={() => toggleSystem("audio")}>
                <Icon name="volume" />
                <span><strong>{t("Audio")}</strong><small>{host?.audioAvailable ? host.audioName || t("Ready") : t("Open settings")}</small></span>
              </button>
              <button className={status?.wsl.installed ? "enabled" : ""} onClick={() => run(() => onOpenSurface("system"))}>
                <Icon name="box" />
                <span><strong>WSL</strong><small>{status?.wsl.defaultDistro || t("No distribution")}</small></span>
              </button>
              <button onClick={() => run(() => onOpenSurface("system"))}>
                <Icon name="memory" />
                <span><strong>{t("Memory")}</strong><small>{status?.system.memoryPercent ?? 0}{t("% used")}</small></span>
              </button>
            </div>
            <div className="system-menu-actions">
              {systemSection === "network" && (
                <button disabled={systemBusy} onClick={() => void openSettings("network")}><Icon name="settings" />{t("Windows network settings")}</button>
              )}
              {systemSection === "audio" && (
                <button disabled={systemBusy} onClick={() => void openSettings("sound")}><Icon name="settings" />{t("Windows sound settings")}</button>
              )}
              {systemSection === "power" && (
                <button disabled={systemBusy} onClick={() => void openSettings("power")}><Icon name="settings" />{t("Windows power settings")}</button>
              )}
              <button
                disabled={systemBusy || !status?.wsl.installed}
                onClick={() => void controlWsl("launch")}
              ><Icon name="play" />{t("Launch")}{status?.wsl.defaultDistro || "WSL"}</button>
              <button
                disabled={systemBusy || !status?.wsl.installed}
                onClick={() => void controlWsl("shutdown")}
              ><Icon name="power" />{t("Shut down WSL")}</button>
              <button disabled={systemBusy} onClick={onRefresh}><Icon name="refresh" />{t("Refresh real status")}</button>
            </div>
            {systemMessage && <div className="system-action-message"><SystemMessage text={systemMessage} kind="status" /></div>}
          </div>
        )}
      </div>
    </header>
  );
}
