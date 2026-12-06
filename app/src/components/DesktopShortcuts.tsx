import { t } from "../lib/i18n";
import type { FeatureSurface, WorkspaceTab } from "../types";
import { LauncherIcon, type LauncherName } from "./LauncherIcon";

type Shortcut = {
  label: string;
  icon: LauncherName;
  tab?: WorkspaceTab;
  surface?: FeatureSurface;
  filePath?: string;
  newWindow?: boolean;
};

const shortcuts: Shortcut[] = [
  { label: "Home", icon: "home", filePath: "~" },
  { label: "Files", icon: "folder", filePath: "~", newWindow: true },
  { label: "Terminal", icon: "terminal", tab: "terminal" },
  { label: "Software", icon: "apps", surface: "software" },
  { label: "Containers", icon: "box", surface: "containers" },
  { label: "Settings", icon: "settings", surface: "system" },
  { label: "Trash", icon: "recycle", filePath: "trash:", newWindow: true }
];

export function DesktopShortcuts({
  onOpenTab,
  onOpenSurface,
  onOpenFiles
}: {
  onOpenTab: (tab: WorkspaceTab) => void;
  onOpenSurface: (surface: FeatureSurface) => void;
  onOpenFiles: (path?: string, forceNew?: boolean) => void;
}) {
  return (
    <nav className="desktop-shortcuts" aria-label={t("Desktop shortcuts")}>
      {shortcuts.map((item) => (
        <button
          className="desktop-shortcut"
          key={item.label}
          onClick={() => item.filePath
            ? onOpenFiles(item.filePath, item.newWindow)
            : item.tab
              ? onOpenTab(item.tab)
              : item.surface && onOpenSurface(item.surface)}
          title={t(item.label)}
        >
          <LauncherIcon icon={item.icon} />
          <span className="shortcut-label">{t(item.label)}</span>
        </button>
      ))}
    </nav>
  );
}
