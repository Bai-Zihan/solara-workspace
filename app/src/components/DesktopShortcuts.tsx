import { t } from "../lib/i18n";
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { SHORTCUT_LAYOUT_KEY, normalizeShortcutSlots, placeShortcuts, moveShortcut, type ShortcutSlot, type ShortcutSlots } from "../../shared/desktop-layout.mjs";
import type { DesktopAppId, FeatureSurface, WorkspaceTab } from "../types";
import { LauncherIcon, type LauncherName } from "./LauncherIcon";

type Shortcut = {
  id: string;
  label: string;
  icon: LauncherName;
  tab?: WorkspaceTab;
  surface?: FeatureSurface;
  external?: DesktopAppId;
  filePath?: string;
  newWindow?: boolean;
};

const shortcuts: Shortcut[] = [
  { id: "files", label: "Files", icon: "folder", filePath: "~", newWindow: true },
  { id: "terminal", label: "Terminal", icon: "terminal", tab: "terminal" },
  { id: "firefox", label: "Firefox", icon: "browser", external: "firefox" },
  { id: "vscode", label: "VS Code", icon: "editor", external: "vscode" },
  { id: "software", label: "Software", icon: "apps", surface: "software" },
  { id: "containers", label: "Containers", icon: "box", surface: "containers" },
  { id: "settings", label: "Settings", icon: "settings", surface: "system" },
  { id: "trash", label: "Trash", icon: "recycle", filePath: "trash:", newWindow: true }
];
const ids = shortcuts.map(item => item.id);
const STEP = 90;
function readSlots() {
  try { const raw = localStorage.getItem(SHORTCUT_LAYOUT_KEY); return normalizeShortcutSlots(raw && raw.length < 16 * 1024 ? JSON.parse(raw) : null, ids); }
  catch { return {}; }
}

export function DesktopShortcuts({
  onOpenTab,
  onOpenSurface,
  onOpenFiles,
  onOpenDesktopApp
}: {
  onOpenTab: (tab: WorkspaceTab) => void;
  onOpenSurface: (surface: FeatureSurface) => void;
  onOpenFiles: (path?: string, forceNew?: boolean) => void;
  onOpenDesktopApp: (id: DesktopAppId, path?: string) => void;
}) {
  const root = useRef<HTMLElement>(null);
  const dragging = useRef<string | null>(null);
  const [saved, setSaved] = useState<ShortcutSlots>(readSlots);
  const [size, setSize] = useState({ rows: 8, columns: 10 });
  const [moving, setMoving] = useState<string | null>(null), [dragged, setDragged] = useState<string | null>(null);
  const [hover, setHover] = useState<ShortcutSlot | null>(null), [notice, setNotice] = useState("");
  const slots = placeShortcuts(ids, saved, size.rows, size.columns);
  const arranging = Boolean(moving || dragged);

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const measure = () => {
      if (!node.clientWidth || !node.clientHeight) return;
      const rows = Math.max(1, Math.floor((node.clientHeight + 12) / STEP));
      const columns = Math.max(1, Math.floor((node.clientWidth + 14) / STEP));
      setSize(current => current.rows === rows && current.columns === columns ? current : { rows, columns });
    };
    measure();
    const observer = new ResizeObserver(measure); observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === SHORTCUT_LAYOUT_KEY || event.key === null) setSaved(readSlots()); };
    window.addEventListener("storage", sync); return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    if (!moving) return;
    const slot = slots[moving];
    root.current?.querySelector<HTMLButtonElement>(`.desktop-slot[data-column="${slot.column}"][data-row="${slot.row}"]`)?.focus();
  }, [moving]);

  function persist(next: ShortcutSlots) {
    setSaved(next); setNotice("");
    try { localStorage.setItem(SHORTCUT_LAYOUT_KEY, JSON.stringify({ version: 1, slots: next })); }
    catch { setNotice("Icon positions changed for this session only; preferences could not be saved."); }
  }
  function move(id: string, target: ShortcutSlot) {
    if (target.column < 0 || target.column >= size.columns || target.row < 0 || target.row >= size.rows) return;
    persist({ ...saved, ...moveShortcut(slots, id, target) });
    setMoving(null); setHover(null);
    root.current?.querySelector<HTMLButtonElement>(`[data-shortcut="${id}"]`)?.focus();
  }
  function target(event: DragEvent): ShortcutSlot | null {
    const bounds = root.current?.getBoundingClientRect();
    if (!bounds) return null;
    const slot = { column: Math.floor((event.clientX - bounds.left) / STEP), row: Math.floor((event.clientY - bounds.top) / STEP) };
    return slot.column >= 0 && slot.column < size.columns && slot.row >= 0 && slot.row < size.rows ? slot : null;
  }
  function open(item: Shortcut) {
    if (moving) { move(moving, slots[item.id]); return; }
    if (item.external) onOpenDesktopApp(item.external);
    else if (item.filePath) onOpenFiles(item.filePath, item.newWindow);
    else if (item.tab) onOpenTab(item.tab);
    else if (item.surface) onOpenSurface(item.surface);
  }
  return (
    <nav ref={root} className={`desktop-shortcuts${arranging ? " arranging" : ""}`} aria-label={t("Desktop shortcuts")}
      onDragOver={event => {
        if (!dragging.current) return;
        event.preventDefault(); event.dataTransfer.dropEffect = "move";
        const next = target(event); setHover(current => current?.column === next?.column && current?.row === next?.row ? current : next);
      }}
      onDrop={event => {
        if (!dragging.current) return;
        event.preventDefault(); const next = target(event); if (next) move(dragging.current, next);
        dragging.current = null; setDragged(null); setHover(null);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && moving) { event.preventDefault(); setMoving(null); }
      }}>
      {arranging && Array.from({ length: size.rows * size.columns }, (_, index) => {
        const column = Math.floor(index / size.rows), row = index % size.rows;
        return <button key={`slot-${column}-${row}`} className={`desktop-slot${hover?.column === column && hover.row === row ? " targeted" : ""}`}
          data-column={column} data-row={row} style={{ left: column * STEP, top: row * STEP }}
          aria-label={t("Column {0}, row {1}", { 0: column + 1, 1: row + 1 })}
          tabIndex={moving ? 0 : -1} onClick={() => { if (moving) move(moving, { column, row }); }} />;
      })}
      {shortcuts.map((item) => slots[item.id] && (
        <button
          className={`desktop-shortcut${dragged === item.id ? " dragging" : ""}`}
          key={item.id} data-shortcut={item.id} data-column={slots[item.id].column} data-row={slots[item.id].row}
          style={{ left: slots[item.id].column * STEP, top: slots[item.id].row * STEP }}
          draggable={!moving}
          onDragStart={event => {
            dragging.current = item.id; setDragged(item.id); setNotice("");
            event.dataTransfer.setData("application/x-solara-shortcut", item.id); event.dataTransfer.effectAllowed = "move";
          }}
          onDragEnd={() => { dragging.current = null; setDragged(null); setHover(null); }}
          onClick={() => open(item)}
          onContextMenu={event => { event.preventDefault(); setMoving(item.id); }}
          onKeyDown={event => {
            if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") { event.preventDefault(); setMoving(item.id); }
            if (event.ctrlKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
              event.preventDefault(); const slot = slots[item.id];
              move(item.id, { column: slot.column + (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0), row: slot.row + (event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0) });
            }
          }}
          title={t("{0} · Drag to move; right-click to choose a slot", { 0: t(item.label) })}
        >
          <LauncherIcon icon={item.icon} />
          <span className="shortcut-label">{t(item.label)}</span>
        </button>
      ))}
      {moving && <div className="desktop-layout-tools" role="status">
        <span>{t("Choose a slot for {0}. Occupied slots swap icons.", { 0: t(shortcuts.find(item => item.id === moving)!.label) })}</span>
        <button onClick={() => setMoving(null)}>{t("Cancel")}</button>
        <button onClick={() => { persist({}); setMoving(null); }}>{t("Reset icon positions")}</button>
      </div>}
      {notice && <p className="desktop-layout-notice" role="status">{t(notice)}</p>}
    </nav>
  );
}
