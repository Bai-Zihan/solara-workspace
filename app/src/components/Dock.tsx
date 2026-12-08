import { t } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import type { DesktopAppId, FeatureSurface, WindowSummary, WorkspaceTab } from "../types";
import { Icon } from "./Icon";
import { LauncherIcon, type LauncherName } from "./LauncherIcon";

type DockItem = {
  label: string;
  icon: LauncherName;
  tab?: WorkspaceTab;
  surface?: FeatureSurface;
  external?: DesktopAppId;
};

const items: DockItem[] = [
  { label: "Terminal", icon: "terminal", tab: "terminal" },
  { label: "操作中心", icon: "book", surface: "operations" },
  { label: "Codex 助手", icon: "spark", surface: "assistant" },
  { label: "Files", icon: "folder", surface: "files" },
  { label: "Firefox", icon: "browser", external: "firefox" },
  { label: "VS Code", icon: "editor", external: "vscode" },
  { label: "Software", icon: "apps", surface: "software" },
  { label: "Containers", icon: "box", surface: "containers" },
  { label: "Settings", icon: "settings", surface: "system" },
  { label: "Activity Monitor", icon: "activity", surface: "activity" }
];

export function Dock({
  active,
  windows,
  onFocusWindow,
  onOpenTab,
  onOpenSurface,
  onOpenFiles,
  onOpenDesktopApp
}: {
  active: WorkspaceTab | FeatureSurface | DesktopAppId;
  windows: WindowSummary[];
  onFocusWindow: (id: string) => void;
  onOpenTab: (tab: WorkspaceTab, forceNew?: boolean) => void;
  onOpenSurface: (surface: FeatureSurface, forceNew?: boolean) => void;
  onOpenFiles: (path?: string, forceNew?: boolean) => void;
  onOpenDesktopApp: (id: DesktopAppId, path?: string) => void;
}) {
  const [menu, setMenu] = useState<DockItem | null>(null);
  const root = useRef<HTMLElement>(null), menuRef = useRef<HTMLDivElement>(null);
  const matches = (item: DockItem) => windows.filter(value => item.external ? value.applicationId === item.external : item.tab ? ["terminal", "guide", "tasks"].includes(value.target) : value.target === item.surface);
  const open = (item: DockItem, forceNew = false) => {
    setMenu(null);
    if (item.external) onOpenDesktopApp(item.external);
    else if (item.tab) onOpenTab(item.tab, forceNew);
    else if (item.surface === "files") onOpenFiles(undefined, forceNew);
    else if (item.surface) onOpenSurface(item.surface, forceNew);
  };
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const dismiss = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setMenu(null); };
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, [menu]);
  return (
    <nav className="dock" aria-label={t("Application dock")} ref={root}>
      {items.map((item) => {
        const opened = matches(item);
        return (
        <button
          key={item.label}
          className={`dock-app ${(item.external || item.tab || item.surface) === active ? "active" : ""} ${opened.length ? "running" : ""}`}
          aria-label={t(item.label)}
          aria-haspopup={item.external ? undefined : "menu"}
          aria-expanded={item.external ? undefined : menu === item}
          onClick={event => event.shiftKey || opened.length < 2 ? open(item, event.shiftKey) : setMenu(current => current === item ? null : item)}
          onContextMenu={event => { event.preventDefault(); if (!item.external) setMenu(item); }}
          onKeyDown={event => {
            if (!item.external && (event.key === "ContextMenu" || event.shiftKey && event.key === "F10" || event.key === "ArrowUp")) { event.preventDefault(); setMenu(item); }
          }}
          title={item.external ? t("Open or restore {0} inside Solara", { 0: t(item.label) }) : t("{0}{1} · Shift-click for a new window; right-click to switch", { 0: t(item.label), 1: opened.length ? t(" · {0} windows", { 0: opened.length }) : "" })}
        >
          <LauncherIcon icon={item.icon} compact />
          <span className="dock-label">{t(item.label)}</span>
          {opened.length > 1 && <span className="dock-count" aria-hidden="true">{opened.length}</span>}
        </button>
      ); })}
      {menu && <div className="dock-window-menu" role="menu" aria-label={t("{0} window list", { 0: t(menu.label) })} ref={menuRef} onKeyDown={event => {
        const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") || []);
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === "Escape") {
          event.preventDefault(); setMenu(null);
          root.current?.querySelector<HTMLButtonElement>(`.dock-app[aria-label="${t(menu.label)}"]`)?.focus();
        } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length]?.focus();
        } else if (event.key === "Tab") setMenu(null);
      }}>
        <strong>{t(menu.label)} <small>{t("{0} windows", { 0: matches(menu).length })}</small></strong>
        {matches(menu).map(item => <button role="menuitem" key={item.id} onClick={() => { onFocusWindow(item.id); setMenu(null); }}>
          <Icon name={item.minimized ? "minimize" : "windows"} /><span>{item.title}<small>{item.minimized ? t("Minimized") : item.active ? t("Current window") : t("Click to switch")}</small></span>
        </button>)}
        <button className="dock-new-window" role="menuitem" onClick={() => open(menu, true)}><Icon name="plus" />{t("New window")}<small>{t("Shift-click")}</small></button>
      </div>}
    </nav>
  );
}
