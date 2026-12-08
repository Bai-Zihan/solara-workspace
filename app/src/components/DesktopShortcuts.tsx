import { t } from "../lib/i18n";
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { SHORTCUT_LAYOUT_KEY, normalizeShortcutSlots, placeShortcuts, moveShortcut, type ShortcutSlot, type ShortcutSlots } from "../../shared/desktop-layout.mjs";
import type { DesktopAppId, DirectoryEntry, FeatureSurface, WorkspaceTab } from "../types";
import { LauncherIcon, type LauncherName } from "./LauncherIcon";
import { Icon } from "./Icon";
import { SystemMessage } from "./SystemMessage";
import { useDesktopFiles } from "./DesktopFiles";
import { FILE_DRAG_TYPE } from "../lib/fileClipboard";

type Shortcut = {
  id: string;
  label: string;
  icon: LauncherName;
  tab?: WorkspaceTab;
  surface?: FeatureSurface;
  external?: DesktopAppId;
  filePath?: string;
  newWindow?: boolean;
  entry?: DirectoryEntry;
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
function readFileSlots(key: string) {
  try { const raw = localStorage.getItem(key); return raw && raw.length <= 128 * 1024 ? JSON.parse(raw) : null; }
  catch { return null; }
}

export function DesktopShortcuts({
  onOpenTab,
  onOpenSurface,
  onOpenFiles,
  onOpenDesktopApp,
  onPreviewFile,
  distro,
  enabled
}: {
  onOpenTab: (tab: WorkspaceTab) => void;
  onOpenSurface: (surface: FeatureSurface) => void;
  onOpenFiles: (path?: string, forceNew?: boolean) => void;
  onOpenDesktopApp: (id: DesktopAppId, path?: string) => void;
  onPreviewFile: (path: string) => void;
  distro?: string | null; enabled: boolean;
}) {
  const root = useRef<HTMLElement>(null);
  const dragging = useRef<string | null>(null);
  const [saved, setSaved] = useState<ShortcutSlots>(readSlots);
  const [size, setSize] = useState({ rows: 8, columns: 10 });
  const [moving, setMoving] = useState<string | null>(null), [dragged, setDragged] = useState<string | null>(null);
  const [hover, setHover] = useState<ShortcutSlot | null>(null), [notice, setNotice] = useState("");
  const fileKey = `solara.desktop.files.v1:${distro || ""}`;
  const [fileSaved, setFileSaved] = useState<unknown>(() => readFileSlots(fileKey));
  const creationSlot = useRef<ShortcutSlot | null>(null);
  const files = useDesktopFiles({ distro, enabled, onOpenFiles, onPreviewFile, onOpenInCode: path => onOpenDesktopApp("vscode", path), onCreated: path => {
    const next = creationSlot.current; creationSlot.current = null;
    if (!next || Object.values(slots).some(slot => slot.column === next.column && slot.row === next.row)) return;
    saveFileSlots({ ...normalizeShortcutSlots(fileSaved, items.filter(item => item.entry).map(item => item.id)), [`file:${path}`]: next });
  } });
  const items: Shortcut[] = [...shortcuts, ...files.entries.map(entry => ({ id: `file:${entry.path}`, label: entry.name, icon: "folder" as const, entry }))];
  const slots = placeShortcuts(items.map(item => item.id), { ...saved, ...normalizeShortcutSlots(fileSaved, items.filter(item => item.entry).map(item => item.id)) }, size.rows, size.columns);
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
    const sync = (event: StorageEvent) => { if (event.key === SHORTCUT_LAYOUT_KEY || event.key === null) setSaved(readSlots()); if (event.key === fileKey || event.key === null) setFileSaved(readFileSlots(fileKey)); };
    window.addEventListener("storage", sync); return () => window.removeEventListener("storage", sync);
  }, [fileKey]);
  useEffect(() => {
    if (!moving) return;
    const slot = slots[moving];
    if (!slot) { setMoving(null); return; }
    root.current?.querySelector<HTMLButtonElement>(`.desktop-slot[data-column="${slot.column}"][data-row="${slot.row}"]`)?.focus();
  }, [moving]);

  function persist(next: ShortcutSlots) {
    setSaved(next); setNotice("");
    try { localStorage.setItem(SHORTCUT_LAYOUT_KEY, JSON.stringify({ version: 1, slots: next })); }
    catch { setNotice("Icon positions changed for this session only; preferences could not be saved."); }
  }
  function saveFileSlots(next: ShortcutSlots) {
    const value = { version: 1, slots: next }; setFileSaved(value);
    try { const text = JSON.stringify(value); if (text.length > 128 * 1024) throw new Error(); localStorage.setItem(fileKey, text); }
    catch { setNotice("Icon positions changed for this session only; preferences could not be saved."); }
  }
  function move(id: string, target: ShortcutSlot) {
    if (target.column < 0 || target.column >= size.columns || target.row < 0 || target.row >= size.rows) return;
    const next = moveShortcut(slots, id, target);
    persist(Object.fromEntries(ids.filter(key => next[key]).map(key => [key, next[key]])));
    saveFileSlots({ ...normalizeShortcutSlots(fileSaved, items.filter(item => item.entry).map(item => item.id)), ...Object.fromEntries(items.filter(item => item.entry && next[item.id]).map(item => [item.id, next[item.id]])) });
    setMoving(null); setHover(null);
    root.current?.querySelector<HTMLButtonElement>(`[data-shortcut="${CSS.escape(id)}"]`)?.focus();
  }
  function target(event: DragEvent): ShortcutSlot | null {
    const bounds = root.current?.getBoundingClientRect();
    if (!bounds) return null;
    const slot = { column: Math.floor((event.clientX - bounds.left) / STEP), row: Math.floor((event.clientY - bounds.top) / STEP) };
    return slot.column >= 0 && slot.column < size.columns && slot.row >= 0 && slot.row < size.rows ? slot : null;
  }
  function open(item: Shortcut) {
    if (moving) { move(moving, slots[item.id]); return; }
    if (item.entry) void files.open(item.entry);
    else if (item.external) onOpenDesktopApp(item.external);
    else if (item.filePath) onOpenFiles(item.filePath, item.newWindow);
    else if (item.tab) onOpenTab(item.tab);
    else if (item.surface) onOpenSurface(item.surface);
  }
  return (
    <nav ref={root} tabIndex={0} className={`desktop-shortcuts${arranging ? " arranging" : ""}`} aria-label={t("Desktop shortcuts")}
      onPointerDown={event => { if (event.target === root.current) root.current?.focus({ preventScroll: true }); }}
      onClick={event => { if (event.target === root.current) { files.clear(); setMoving(null); } }}
      onContextMenu={event => {
        setMoving(null);
        const bounds = root.current?.getBoundingClientRect();
        creationSlot.current = bounds ? { column: Math.floor((event.clientX - bounds.left) / STEP), row: Math.floor((event.clientY - bounds.top) / STEP) } : null;
        files.context(event, null);
      }}
      onDragOver={event => {
        if (!dragging.current) { if (files.writable && event.dataTransfer.types.includes(FILE_DRAG_TYPE)) { event.preventDefault(); event.dataTransfer.dropEffect = event.ctrlKey ? "copy" : "move"; } return; }
        event.preventDefault(); event.dataTransfer.dropEffect = "move";
        const next = target(event); setHover(current => current?.column === next?.column && current?.row === next?.row ? current : next);
      }}
      onDrop={event => {
        if (!dragging.current) { files.drop(event); return; }
        event.preventDefault(); const next = target(event); if (next) move(dragging.current, next);
        dragging.current = null; setDragged(null); setHover(null);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && moving) { event.preventDefault(); setMoving(null); }
        files.key(event);
      }}>
      {arranging && Array.from({ length: size.rows * size.columns }, (_, index) => {
        const column = Math.floor(index / size.rows), row = index % size.rows;
        return <button key={`slot-${column}-${row}`} className={`desktop-slot${hover?.column === column && hover.row === row ? " targeted" : ""}`}
          data-column={column} data-row={row} style={{ left: column * STEP, top: row * STEP }}
          aria-label={t("Column {0}, row {1}", { 0: column + 1, 1: row + 1 })}
          tabIndex={moving ? 0 : -1} onClick={() => { if (moving) move(moving, { column, row }); }} />;
      })}
      {items.map((item) => slots[item.id] && (
        <button
          className={`desktop-shortcut${dragged === item.id ? " dragging" : ""}${item.entry && files.selected.has(item.entry.path) ? " selected" : ""}`}
          key={item.id} data-shortcut={item.id} data-column={slots[item.id].column} data-row={slots[item.id].row}
          data-desktop-file={item.entry?.path} aria-pressed={item.entry ? files.selected.has(item.entry.path) : undefined}
          style={{ left: slots[item.id].column * STEP, top: slots[item.id].row * STEP }}
          draggable={!moving}
          onDragStart={event => {
            dragging.current = item.id; setDragged(item.id); setNotice("");
            event.dataTransfer.setData("application/x-solara-shortcut", item.id); event.dataTransfer.effectAllowed = "move";
            if (item.entry && distro) { event.dataTransfer.setData(FILE_DRAG_TYPE, JSON.stringify({ distro, mode: event.ctrlKey ? "copy" : "move", items: files.dragItems(item.entry) })); event.dataTransfer.effectAllowed = "copyMove"; }
          }}
          onDragEnd={() => { dragging.current = null; setDragged(null); setHover(null); }}
          onClick={event => { if (item.entry && !moving) { creationSlot.current = null; files.select(item.entry, event); } else open(item); }}
          onDoubleClick={() => { if (item.entry) open(item); }}
          onContextMenu={event => { event.preventDefault(); event.stopPropagation(); if (item.entry) { creationSlot.current = null; files.context(event, item.entry); } else setMoving(item.id); }}
          onDragOver={event => { if (item.entry?.isDirectory && files.writable && event.dataTransfer.types.includes(FILE_DRAG_TYPE)) { event.preventDefault(); event.stopPropagation(); } }}
          onDrop={event => { if (item.entry?.isDirectory) files.drop(event, item.entry.path); }}
          onKeyDown={event => {
            if (!item.entry && (event.key === "ContextMenu" || event.shiftKey && event.key === "F10")) { event.preventDefault(); setMoving(item.id); }
            if (event.ctrlKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
              event.preventDefault(); const slot = slots[item.id];
              move(item.id, { column: slot.column + (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0), row: slot.row + (event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0) });
            }
          }}
          title={item.entry ? item.entry.path : t("{0} · Drag to move; right-click to choose a slot", { 0: t(item.label) })}
        >
          {item.entry && !item.entry.isDirectory ? <span className="desktop-document-icon" aria-hidden="true"><Icon name="document" /><small data-i18n-content="name">{item.entry.name.includes(".") ? item.entry.name.split(".").at(-1)?.slice(0, 5).toUpperCase() : ""}</small></span> : <LauncherIcon icon={item.icon} />}
          <span className="shortcut-label" data-i18n-content={item.entry ? "name" : undefined}>{item.entry ? item.label : t(item.label)}</span>
        </button>
      ))}
      {moving && <div className="desktop-layout-tools" role="status">
        <span>{t("Choose a slot for {0}. Occupied slots swap icons.", { 0: items.find(item => item.id === moving)?.entry ? items.find(item => item.id === moving)!.label : t(items.find(item => item.id === moving)?.label || "Files") })}</span>
        <button onClick={() => setMoving(null)}>{t("Cancel")}</button>
        <button onClick={() => { persist({}); saveFileSlots({}); setMoving(null); }}>{t("Reset icon positions")}</button>
      </div>}
      {notice && <p className="desktop-layout-notice" role="status">{t(notice)}</p>}
      {files.error && <div className="desktop-files-summary" role="alert"><SystemMessage text={files.error} /><button onClick={files.refresh}>{t("Retry")}</button></div>}
      {!files.error && items.some(item => !slots[item.id]) && <div className="desktop-files-summary" role="status"><span>{t("Some desktop items do not fit. Open the desktop folder to see all files.")}</span><button onClick={() => void files.openFolder()}>{t("Open desktop folder")}</button></div>}
      {files.overlays}
    </nav>
  );
}
