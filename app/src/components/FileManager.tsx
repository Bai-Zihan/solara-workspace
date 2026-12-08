import { getLocale, t } from "../lib/i18n";
import { SystemMessage } from "./SystemMessage";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ensureDesktopDirectory, getDesktopDirectory, getDirectory, getFileInfo, mutateFiles, mutateTrash, openFile } from "../lib/api";
import { recordRecentFile, removeRecentFiles, useRecentFiles, type RecentFile } from "../lib/workbench";
import { FILE_DRAG_TYPE, FILES_CHANGED, filesChanged, selectFiles, setFileClipboard, useFileClipboard } from "../lib/fileClipboard";
import type { FileClipboard } from "../lib/fileClipboard";
import type { DirectoryEntry, DirectoryPayload, FileActionResult, ShellRequest, StatusPayload } from "../types";
import { useDialog } from "../lib/useDialog";
import { Icon } from "./Icon";
import { fileExtension, fileOpener } from "../../shared/file-opening.mjs";
import { getFileOpening } from "../lib/file-opening";
import { FileOpenDialog, type ConcreteFileOpener } from "./FileOpenDialog";
import { FileCreationRow, FileCreationTypeMenu } from "./FileCreationRow";
import { fileCreationType, type FileCreationTypeId } from "../../shared/file-creation.mjs";

type ViewMode = "grid" | "list";
type SortMode = "name" | "modified" | "size";
type VirtualView = "files" | "recent" | "starred";
export type DialogState =
  | { type: "new-folder" }
  | { type: "rename"; entry: DirectoryEntry }
  | { type: "trash" | "delete"; entries: DirectoryEntry[] }
  | { type: "empty"; revision: string }
  | { type: "properties"; entry: DirectoryEntry }
  | null;

const FAVORITES_KEY = "solara.files.favorites.v1";

function formatBytes(value: number) {
  if (!value) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index > 1 ? 1 : 0)} ${units[index]}`;
}

function formatDate(value: number) {
  if (!value) return t("Unknown");
  return new Intl.DateTimeFormat(getLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(value));
}

function basename(value: string) {
  const parts = value.split("/").filter(Boolean);
  return parts.at(-1) || "/";
}

function dirname(value: string) {
  const parts = value.split("/").filter(Boolean);
  if (parts.length <= 1) return "/";
  return `/${parts.slice(0, -1).join("/")}`;
}

function fileCategory(entry: DirectoryEntry) {
  if (entry.isDirectory || entry.type === "directory") return entry.kind === "folder" ? "folder" : entry.kind;
  const extension = entry.name.split(".").at(-1)?.toLowerCase() || "";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(extension)) return "image";
  if (["mp3", "wav", "flac", "ogg", "m4a"].includes(extension)) return "audio";
  if (["mp4", "mkv", "mov", "webm", "avi"].includes(extension)) return "video";
  if (["zip", "tar", "gz", "bz2", "xz", "7z", "rar"].includes(extension)) return "archive";
  if (["md", "txt", "pdf", "doc", "docx"].includes(extension)) return "document";
  if (["js", "jsx", "ts", "tsx", "py", "rs", "go", "c", "cpp", "h", "json", "yaml", "yml", "toml", "sh"].includes(extension)) return "code";
  return "file";
}

function FileGlyph({ entry, size = 1 }: { entry: DirectoryEntry; size?: number }) {
  const category = fileCategory(entry);
  const folder = entry.isDirectory || entry.type === "directory";
  const label = folder
    ? entry.name.slice(0, 1).toUpperCase()
    : entry.name.split(".").at(-1)?.slice(0, 3).toUpperCase() || "FILE";
  return (
    <span className={`file-glyph ${category}`} style={{ "--file-icon-scale": size } as React.CSSProperties}>
      <Icon name={folder ? "folder" : category === "image" ? "image" : category === "audio" ? "music" : category === "video" ? "video" : category === "archive" ? "archive" : category === "code" ? "code" : "document"} />
      <small>{label}</small>
    </span>
  );
}

export function FileDialog({
  dialog,
  busy,
  onClose,
  onSubmit
}: {
  dialog: Exclude<DialogState, null>;
  busy: boolean;
  onClose: () => void;
  onSubmit: (value?: string) => void;
}) {
  const [value, setValue] = useState(dialog.type === "rename" ? dialog.entry.name : "");
  const dialogRef = useDialog(onClose, busy);
  const entry = "entry" in dialog ? dialog.entry : null;

  if (dialog.type === "properties" && entry) {
    return (
      <div className="file-dialog-backdrop" ref={dialogRef} onPointerDown={onClose}>
        <section className="file-dialog properties" role="dialog" aria-modal="true" onPointerDown={(event) => event.stopPropagation()}>
          <header><FileGlyph entry={entry} /><div><strong data-i18n-content="name">{entry.name}</strong><small>{t("Properties")}</small></div></header>
          <dl>
            <div><dt>{t("Type")}</dt><dd>{entry.type === "directory" ? t("Folder") : t(fileCategory(entry))}</dd></div>
            <div><dt>{t("Location")}</dt><dd>{dirname(entry.path)}</dd></div>
            <div><dt>{t("Size")}</dt><dd>{formatBytes(entry.sizeBytes)}</dd></div>
            <div><dt>{t("Modified")}</dt><dd>{formatDate(entry.modifiedAt)}</dd></div>
            <div><dt>{t("Path")}</dt><dd><code>{entry.path}</code></dd></div>
            {entry.originalPath && <div><dt>{t("Original location")}</dt><dd>{entry.originalPath}</dd></div>}
            {entry.trashedAt ? <div><dt>{t("Deleted")}</dt><dd>{formatDate(entry.trashedAt)}</dd></div> : null}
            {entry.warning && <div><dt>{t("Warning")}</dt><dd><SystemMessage text={entry.warning} /></dd></div>}
          </dl>
          <footer><button className="primary" onClick={onClose}>{t("Close")}</button></footer>
        </section>
      </div>
    );
  }

  if (dialog.type === "trash" || dialog.type === "delete" || dialog.type === "empty") {
    const permanent = dialog.type !== "trash";
    return (
      <div className="file-dialog-backdrop" ref={dialogRef} onPointerDown={onClose}>
        <section className="file-dialog" role="dialog" aria-modal="true" onPointerDown={(event) => event.stopPropagation()}>
          <header><span className="file-dialog-icon warning"><Icon name="trash" /></span><div><strong>{dialog.type === "empty" ? t("Empty Trash?") : permanent ? t("Delete permanently?") : t("Move to Trash?")}</strong><small>{dialog.type === "empty" ? t("All items currently in Trash") : t("{0} item(s)", { 0: dialog.entries.length })}</small></div></header>
          <p>{permanent ? t("These files will be permanently removed. This cannot be undone.") : t("The selected items will be moved to the Linux Trash and can be restored later.")}</p>
          <footer><button onClick={onClose} disabled={busy}>{t("Cancel")}</button><button className="danger" onClick={() => onSubmit()} disabled={busy}>{busy ? t("Working...") : permanent ? t("Delete permanently") : t("Move to Trash")}</button></footer>
        </section>
      </div>
    );
  }

  const isRename = dialog.type === "rename";
  return (
    <div className="file-dialog-backdrop" ref={dialogRef} onPointerDown={onClose}>
      <form
        className="file-dialog"
        role="dialog"
        aria-modal="true"
        onPointerDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) onSubmit(value.trim());
        }}
      >
        <header><span className="file-dialog-icon"><Icon name={isRename ? "rename" : "folder"} /></span><div><strong>{isRename ? t("Rename item") : t("New folder")}</strong><small>{isRename ? entry?.path : t("Create inside the current folder")}</small></div></header>
        <label><span>{t("Name")}</span><input value={value} onFocus={event => event.currentTarget.select()} onChange={(event) => setValue(event.target.value)} /></label>
        <footer><button type="button" onClick={onClose} disabled={busy}>{t("Cancel")}</button><button className="primary" type="submit" disabled={busy || !value.trim()}>{busy ? t("Working...") : isRename ? t("Rename") : t("Create")}</button></footer>
      </form>
    </div>
  );
}

export function FileManager({
  status,
  initialPath = "~",
  initialView = "files",
  refreshToken,
  onOpenWindow,
  onCommand,
  onPreviewFile,
  onRunProject,
  onAskAssistant,
  onOpenInCode,
  onLocationChange
}: {
  status: StatusPayload | null;
  initialPath?: string;
  initialView?: VirtualView;
  refreshToken: number;
  onOpenWindow: (path: string) => void;
  onCommand: (request: ShellRequest) => void;
  onPreviewFile: (path: string) => void;
  onRunProject?: (path: string) => void;
  onAskAssistant?: (path: string) => void;
  onOpenInCode?: (path: string) => void;
  onLocationChange: (path: string, title: string, view?: VirtualView) => void;
}) {
  const distro = status?.wsl.defaultDistro;
  const rootRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const pathInputRef = useRef<HTMLInputElement>(null);
  const onLocationChangeRef = useRef(onLocationChange);
  const [location, setLocation] = useState(initialPath);
  const [history, setHistory] = useState([initialPath]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [directory, setDirectory] = useState<DirectoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editingPath, setEditingPath] = useState(false);
  const [pathInput, setPathInput] = useState("");
  const [view, setView] = useState<ViewMode>("grid");
  const [sort, setSort] = useState<SortMode>("name");
  const [showHidden, setShowHidden] = useState(false);
  const [virtualView, setVirtualView] = useState<VirtualView>(initialView);
  const recents = useRecentFiles();
  const locatePath = useRef("");
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const anchor = useRef("");
  const clipboard = useFileClipboard();
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; entry: DirectoryEntry | null; create?: boolean } | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [newFile, setNewFile] = useState<{ id: string; path: string; distro: string; type: FileCreationTypeId } | null>(null);
  const creation = useRef(newFile); creation.current = newFile;
  const currentLocation = useRef({ location, virtualView }); currentLocation.current = { location, virtualView };
  const [choosingApp, setChoosingApp] = useState<DirectoryEntry | null>(null);
  const opening = useRef(false), currentDistro = useRef(distro); currentDistro.current = distro;
  const [dialogBusy, setDialogBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [iconScale, setIconScale] = useState(1);
  const [availableHomeDirectories, setAvailableHomeDirectories] = useState<Set<string> | null>(null);
  const [desktopLocation, setDesktopLocation] = useState<{ distro: string; path: string } | null>(null);
  const [favorites, setFavorites] = useState<DirectoryEntry[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
    } catch {
      return [];
    }
  });

  useEffect(() => {
    onLocationChangeRef.current = onLocationChange;
  }, [onLocationChange]);

  useEffect(() => {
    if (!initialPath || initialPath === location) return;
    setLocation(initialPath);
    setHistory([initialPath]);
    setHistoryIndex(0);
    setVirtualView(initialView);
    setSelectedPaths(new Set());
    setNewFile(null);
  }, [initialPath]);
  useEffect(() => { setVirtualView(initialView); setSelectedPaths(new Set()); setNewFile(null); }, [initialView]);
  useEffect(() => { setNewFile(null); }, [distro]);
  useEffect(() => {
    onLocationChangeRef.current(location, virtualView === "recent" ? "Files - Recent" : virtualView === "starred" ? "Files - Starred" : location === "trash:" ? "Trash" : `Files - ${basename(location)}`, virtualView);
  }, [location, virtualView]);

  const navigate = useCallback((nextPath: string, mode: "push" | "history" = "push") => {
    if (!nextPath) return;
    setVirtualView("files");
    setSelectedPaths(new Set());
    setNewFile(null);
    setQuery("");
    setLocation(nextPath);
    if (mode === "push") {
      setHistory((current) => [...current.slice(0, historyIndex + 1), nextPath]);
      setHistoryIndex((current) => current + 1);
    }
  }, [historyIndex]);

  useEffect(() => {
    if (!distro || virtualView !== "files") {
      setLoading(false);
      setError("");
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    getDirectory(location, distro)
      .then((payload) => {
        if (!active) return;
        setDirectory(payload);
        setNewFile(current => current?.path === location && current.distro === distro ? { ...current, path: payload.path } : current);
        setLocation(payload.path);
        setLoading(false);
        if (locatePath.current) { setSelectedPaths(new Set(payload.entries.some(entry => entry.path === locatePath.current) ? [locatePath.current] : [])); locatePath.current = ""; }
      })
      .catch((reason) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : "Unable to read this folder");
        setLoading(false);
      });
    return () => { active = false; };
  }, [distro, location, reloadKey, refreshToken, virtualView]);

  useEffect(() => {
    const changed = (event: Event) => {
      if ((event as CustomEvent).detail === distro) setReloadKey(value => value + 1);
    };
    window.addEventListener(FILES_CHANGED, changed);
    return () => window.removeEventListener(FILES_CHANGED, changed);
  }, [distro]);

  useEffect(() => {
    if (!distro) return;
    let active = true;
    getDesktopDirectory(distro).then(payload => {
      if (active && typeof payload.path === "string") setDesktopLocation({ distro, path: payload.path });
    }).catch(() => {});
    getDirectory("~", distro)
      .then((payload) => {
        if (!active) return;
        setAvailableHomeDirectories(new Set(
          payload.entries.filter((entry) => entry.type === "directory").map((entry) => entry.name)
        ));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [distro, reloadKey]);

  useEffect(() => {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  }, [favorites]);

  useEffect(() => {
    function dismiss() {
      setContextMenu(null);
    }
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 6500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (editingPath) { pathInputRef.current?.focus(); pathInputRef.current?.select(); }
  }, [editingPath]);

  useLayoutEffect(() => {
    const root = rootRef.current, menu = contextMenuRef.current;
    if (!contextMenu || !root || !menu) return;
    const availableHeight = Math.min(root.clientHeight, window.innerHeight - 90 - root.getBoundingClientRect().top);
    menu.style.maxHeight = `${Math.max(0, availableHeight - 16)}px`;
    menu.style.left = `${Math.max(8, Math.min(contextMenu.x, root.clientWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(contextMenu.y, availableHeight - menu.offsetHeight - 8))}px`;
  }, [contextMenu]);

  const home = directory?.home || status?.wsl.home || "";
  const isTrash = virtualView === "files" && Boolean(directory?.isTrash);
  const isWritableLocation = Boolean(directory?.writable) && virtualView === "files" && !loading && !error;
  useEffect(() => {
    if (!newFile || loading || newFile.path !== directory?.path || newFile.distro !== distro) return;
    if (!isWritableLocation) { setNewFile(null); setToast("Choose a writable folder to create a file."); }
  }, [newFile, loading, directory?.path, distro, isWritableLocation]);
  const sourceEntries = useMemo(() => virtualView === "recent" ? recents.filter(item => item.distro === distro) : virtualView === "starred" ? favorites : directory?.entries || [], [virtualView, recents, distro, favorites, directory]);
  const visibleEntries = useMemo(() => {
    const filtered = sourceEntries.filter((entry) => (
      (isTrash || virtualView === "recent" || showHidden || !entry.hidden)
      && entry.name.toLowerCase().includes(query.trim().toLowerCase())
    ));
    return [...filtered].sort((left, right) => {
      if (virtualView === "recent") return (right as RecentFile).openedAt - (left as RecentFile).openedAt;
      if (sort === "modified") return right.modifiedAt - left.modifiedAt;
      if (sort === "size") return right.sizeBytes - left.sizeBytes;
      const directoryOrder = Number(right.type === "directory") - Number(left.type === "directory");
      return directoryOrder || left.name.localeCompare(right.name, undefined, { numeric: true });
    });
  }, [query, showHidden, sort, sourceEntries, virtualView, isTrash]);

  const selectedEntries = visibleEntries.filter(entry => selectedPaths.has(entry.path));
  const selected = selectedEntries.length === 1 ? selectedEntries[0] : null;
  const canPaste = isWritableLocation && clipboard?.distro === distro && !dialogBusy;
  const favoritePaths = useMemo(() => new Set(favorites.map((entry) => entry.path)), [favorites]);
  const cutPaths = useMemo(() => new Set(clipboard && clipboard.distro === distro && clipboard.mode === "move" ? clipboard.items.map(item => item.path) : []), [clipboard, distro]);
  const breadcrumbs = useMemo(() => {
    const path = directory?.path || "";
    if (!path) return [];
    if (path === "trash:") return [{ label: "Trash", path: "trash:" }];
    if (home && (path === home || path.startsWith(`${home}/`))) {
      const relative = path.slice(home.length).split("/").filter(Boolean);
      return [
        { label: "Home", path: home },
        ...relative.map((part, index) => ({
          label: part,
          path: `${home}/${relative.slice(0, index + 1).join("/")}`
        }))
      ];
    }
    const parts = path.split("/").filter(Boolean);
    return [
      { label: "File System", path: "/" },
      ...parts.map((part, index) => ({
        label: part,
        path: `/${parts.slice(0, index + 1).join("/")}`
      }))
    ];
  }, [directory?.path, home]);

  function goBack() {
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1;
    setHistoryIndex(nextIndex);
    navigate(history[nextIndex], "history");
  }

  function goForward() {
    if (historyIndex >= history.length - 1) return;
    const nextIndex = historyIndex + 1;
    setHistoryIndex(nextIndex);
    navigate(history[nextIndex], "history");
  }

  async function openEntry(entry: DirectoryEntry) {
    setContextMenu(null);
    if (entry.isDirectory || entry.type === "directory") {
      if (isTrash) { setToast("Restore this folder to browse its contents."); return; }
      navigate(entry.path);
      return;
    }
    if (isTrash) { onPreviewFile(entry.path); return; }
    const preferences = getFileOpening();
    const preferred = preferences.extensions[fileExtension(entry.path)];
    if (preferred) { openUsing(entry, preferred); return; }
    if (preferences.text === "builtin") { onPreviewFile(entry.path); return; }
    if (opening.current || !distro) return;
    opening.current = true;
    const requestedDistro = distro;
    try {
      const info = await getFileInfo(entry.path, distro);
      if (!rootRef.current?.isConnected || currentDistro.current !== requestedDistro) return;
      openUsing(entry, fileOpener(getFileOpening(), entry.path, info.kind));
    } catch (reason) { setToast(reason instanceof Error ? reason.message : "Unable to open the file"); }
    finally { opening.current = false; }
  }

  function openUsing(entry: DirectoryEntry, opener: ConcreteFileOpener | "ask") {
    setContextMenu(null);
    if (opener === "ask") setChoosingApp(entry);
    else if (opener === "builtin") onPreviewFile(entry.path);
    else if (opener === "vscode" && onOpenInCode) onOpenInCode(entry.path);
    else if (opener === "vscode") setChoosingApp(entry);
    else void openNative(entry);
  }

  async function openNative(entry: DirectoryEntry) {
    try {
      const result = await openFile(entry.path, distro);
      setToast(result.message);
      if (distro) { try { const info = await getFileInfo(entry.path, distro); recordRecentFile(distro, info); } catch { /* An external app can succeed even if preview metadata is unavailable. */ } }
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Unable to open the file");
    }
  }

  function openTerminal(entry?: DirectoryEntry) {
    const cwd = entry?.isDirectory || entry?.type === "directory" ? entry.path : entry ? dirname(entry.path) : directory?.path;
    if (!cwd) return;
    onCommand({
      id: crypto.randomUUID(),
      cwd,
      command: "printf 'Location: %s\\n\\n' \"$PWD\" && ls -la"
    });
  }

  function toggleFavorite(entry: DirectoryEntry) {
    setFavorites((current) => favoritePaths.has(entry.path)
      ? current.filter((item) => item.path !== entry.path)
      : [...current, entry]);
    setToast(favoritePaths.has(entry.path) ? "Removed from Starred" : "Added to Starred");
    setContextMenu(null);
  }

  async function submitDialog(value?: string) {
    if (!dialog || !directory) return;
    setDialogBusy(true);
    try {
      let result: FileActionResult;
      if (dialog.type === "new-folder") {
        result = await mutateFiles({ action: "create-folder", path: directory.path, name: value }, distro);
      } else if (dialog.type === "rename") {
        result = await mutateFiles({ action: "rename", items: selectFiles([dialog.entry]), name: value }, distro);
      } else if (dialog.type === "trash") {
        result = await mutateFiles({ action: "trash", items: selectFiles(dialog.entries) }, distro);
      } else if (dialog.type === "delete") {
        result = await mutateTrash({ action: "delete", ids: dialog.entries.map(item => item.trashId!), confirmed: true }, distro);
      } else if (dialog.type === "empty") {
        result = await mutateTrash({ action: "empty", revision: dialog.revision, confirmed: true }, distro);
      } else {
        return;
      }
      setToast(result.message);
      if (result.ok || result.completed?.length) setDialog(null);
      setSelectedPaths(new Set());
      filesChanged(distro);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "File operation failed");
    } finally {
      setDialogBusy(false);
    }
  }

  function beginNewFile(entry?: DirectoryEntry, type: FileCreationTypeId = "custom") {
    if (!isWritableLocation || dialogBusy || !directory || !distro) return;
    const path = entry && (entry.isDirectory || entry.type === "directory") ? entry.path : directory.path;
    if (path !== directory.path) navigate(path);
    setContextMenu(null); setDialog(null); setQuery(""); setSelectedPaths(new Set());
    setNewFile({ id: crypto.randomUUID(), path, distro, type });
  }

  function showCreationTypes() { setContextMenu(current => current ? { ...current, create: true } : null); }
  function hideCreationTypes() {
    setContextMenu(current => current ? { ...current, create: false } : null);
    requestAnimationFrame(() => contextMenuRef.current?.querySelector<HTMLButtonElement>("[data-file-create-trigger]")?.focus());
  }

  async function createNewFile(request: NonNullable<typeof newFile>, name: string, type: FileCreationTypeId): Promise<string | null> {
    if (dialogBusy || currentDistro.current !== request.distro || creation.current?.id !== request.id || !isWritableLocation || directory?.path !== request.path) return "Choose a writable folder to create a file.";
    setDialogBusy(true);
    try {
      const content = fileCreationType(type).content;
      const result = await mutateFiles({ action: "create-file", path: request.path, name, ...(content ? { content } : {}) }, request.distro);
      if (!result.ok || !result.path) return result.message || "File operation failed";
      const stillHere = rootRef.current?.isConnected && currentDistro.current === request.distro && creation.current?.id === request.id && currentLocation.current.location === request.path && currentLocation.current.virtualView === "files";
      if (stillHere) {
        locatePath.current = result.path;
        setSelectedPaths(new Set([result.path])); setNewFile(null); setToast(result.message);
        if (name.startsWith(".")) setShowHidden(true);
        void openEntry({ name, path: result.path, type: "file", kind: "file", sizeBytes: 0, modifiedAt: Date.now(), hidden: name.startsWith(".") });
      }
      filesChanged(request.distro);
      return null;
    } catch (reason) { return reason instanceof Error ? reason.message : "File operation failed"; }
    finally { setDialogBusy(false); }
  }

  function showRecent() {
    setNewFile(null);
    setVirtualView("recent");
    setView("list");
    setSelectedPaths(new Set());
    setQuery("");
  }

  function locate(entry: DirectoryEntry) {
    locatePath.current = entry.path;
    navigate(dirname(entry.path));
    setReloadKey(value => value + 1); setContextMenu(null);
  }
  function clearRecent(paths?: string[]) {
    if (!distro || !paths && !window.confirm(t("Clear recent history for this distribution? No files or recovery drafts will be deleted."))) return;
    try { removeRecentFiles(distro, paths); setSelectedPaths(new Set()); setToast(paths ? "Removed from recent history" : "Recent history cleared. No files were deleted."); }
    catch { setToast("Could not update recent file history"); }
    setContextMenu(null);
  }

  function showStarred() {
    setNewFile(null);
    setVirtualView("starred");
    setSelectedPaths(new Set());
    setQuery("");
  }

  function editPath() {
    setPathInput(location === "~" ? home || "~" : location);
    setEditingPath(true);
    setContextMenu(null);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (dialog || choosingApp || event.nativeEvent.isComposing) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === "l") { event.preventDefault(); editPath(); return; }
    if (event.altKey && ["ArrowLeft", "ArrowRight", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "ArrowLeft") goBack();
      else if (event.key === "ArrowRight") goForward();
      else if (directory?.parent) navigate(directory.parent);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && key === "h") { event.preventDefault(); setShowHidden(current => !current); return; }
    if (event.key === "F5") { event.preventDefault(); setReloadKey(current => current + 1); return; }
    if (event.key === "Escape") { setContextMenu(null); setQuery(""); setSelectedPaths(new Set()); }
    if ((event.target as HTMLElement).closest("input, textarea, select, [contenteditable=true]")) return;
    if ((event.ctrlKey || event.metaKey) && key === "n" && !event.shiftKey && isWritableLocation) { event.preventDefault(); beginNewFile(); return; }
    if (event.key === "Enter" && selected) void openEntry(selected);
    if (event.key === "F2" && selected && isWritableLocation) { event.preventDefault(); setDialog({ type: "rename", entry: selected }); }
    if (event.key === "Delete" && selectedEntries.length && (isWritableLocation || isTrash)) {
      event.preventDefault(); setDialog({ type: isTrash ? "delete" : "trash", entries: selectedEntries });
    }
    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase();
      if (key === "a") { event.preventDefault(); setSelectedPaths(new Set(visibleEntries.map(item => item.path))); }
      if ((key === "c" || key === "x") && selectedEntries.length && !isTrash) { event.preventDefault(); copySelection(key === "x" ? "move" : "copy"); }
      if (key === "v" && canPaste) { event.preventDefault(); void paste(); }
    }
    if (event.key.toLowerCase() === "n" && event.ctrlKey && event.shiftKey && isWritableLocation) {
      event.preventDefault();
      setDialog({ type: "new-folder" });
    }
  }

  function copySelection(mode: "copy" | "move") {
    if (!distro || !selectedEntries.length || isTrash || virtualView === "recent" || mode === "move" && !isWritableLocation) return;
    setFileClipboard({ distro, mode, items: selectFiles(selectedEntries) });
    setToast(t(mode === "move" ? "{0} item(s) cut. Open a destination and paste." : "{0} item(s) copied. Open a destination and paste.", { 0: selectedEntries.length }));
    setContextMenu(null);
  }

  async function paste(value = clipboard, destination = directory?.path) {
    if (!value || value.distro !== distro || !destination || dialogBusy) return;
    setDialogBusy(true);
    setContextMenu(null);
    setToast("Transferring files...");
    try {
      const result = await mutateFiles({ action: value.mode, items: value.items, destination }, distro);
      setToast(result.message);
      if (value.mode === "move") {
        const completed = new Set(result.completed?.map(item => item.source));
        const remaining = value.items.filter(item => !completed.has(item.path));
        setFileClipboard(remaining.length ? { ...value, items: remaining } : null);
      }
      filesChanged(distro);
    } catch (reason) { setToast(reason instanceof Error ? reason.message : "Transfer failed"); }
    finally { setDialogBusy(false); }
  }

  async function restoreItems(entries = selectedEntries) {
    if (dialogBusy || !entries.length) return;
    setContextMenu(null);
    setDialogBusy(true);
    try {
      const result = await mutateTrash({ action: "restore", ids: entries.map(item => item.trashId!) }, distro);
      setToast(result.message);
      setSelectedPaths(new Set());
      filesChanged(distro);
    } catch (reason) { setToast(reason instanceof Error ? reason.message : "Restore failed"); }
    finally { setDialogBusy(false); }
  }

  function selectEntry(entry: DirectoryEntry, event: React.MouseEvent) {
    if (event.shiftKey && anchor.current) {
      const start = visibleEntries.findIndex(item => item.path === anchor.current);
      const end = visibleEntries.indexOf(entry);
      if (start >= 0) { setSelectedPaths(new Set(visibleEntries.slice(Math.min(start, end), Math.max(start, end) + 1).map(item => item.path))); return; }
    }
    anchor.current = entry.path;
    setSelectedPaths(current => {
      if (!event.ctrlKey && !event.metaKey) return new Set([entry.path]);
      const next = new Set(current);
      if (next.has(entry.path)) next.delete(entry.path); else next.add(entry.path);
      return next;
    });
  }

  function drop(event: React.DragEvent, destination: string) {
    if (!event.dataTransfer.types.includes(FILE_DRAG_TYPE) || !isWritableLocation) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      const data = JSON.parse(event.dataTransfer.getData(FILE_DRAG_TYPE)) as FileClipboard;
      if (data.mode === "copy" || data.mode === "move") void paste(data, destination);
    } catch { setToast("Invalid file drag data"); }
  }

  if (!distro) {
    return (
      <div className="feature-state">
        <span className="large-state-icon"><Icon name="folder" /></span>
        <strong>{t("Connect a WSL distribution first")}</strong>
        <span>{t("Files reads and manages the selected Linux distribution.")}</span>
      </div>
    );
  }

  const commonLocations = [
    { label: "Desktop", icon: "desktop" as const },
    { label: "Documents", icon: "document" as const },
    { label: "Downloads", icon: "download" as const },
    { label: "Pictures", icon: "image" as const },
    { label: "Music", icon: "music" as const },
    { label: "Videos", icon: "video" as const }
  ];

  return (
    <div
      className="file-manager"
      ref={rootRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPointerDown={event => {
        if (!(event.target as HTMLElement).closest("input, textarea, select, button")) rootRef.current?.focus({ preventScroll: true });
      }}
    >
      <aside className="file-sidebar">
        <div className="file-sidebar-brand"><span><Icon name="folder" /></span><strong>{t("Files")}</strong></div>
        <nav>
          <button className={virtualView === "files" && directory?.path === home ? "active" : ""} onClick={() => navigate(home || "~")}><Icon name="home" />{t("Home")}</button>
          <button className={virtualView === "recent" ? "active" : ""} onClick={showRecent}><Icon name="recent" />{t("Recent")}</button>
          <button className={virtualView === "starred" ? "active" : ""} onClick={showStarred}><Icon name="star" />{t("Starred")}<small>{favorites.length || ""}</small></button>
          <span className="file-sidebar-separator" />
          {commonLocations.map((item) => {
            const available = item.label === "Desktop" || availableHomeDirectories === null || availableHomeDirectories.has(item.label);
            return (
              <button
                key={item.label}
                disabled={!available}
                onClick={() => {
                  if (item.label !== "Desktop" || !distro) { navigate(`${home}/${item.label}`); return; }
                  const requestedDistro = distro;
                  void getDesktopDirectory(distro).then(async desktop => desktop.exists === false ? (await ensureDesktopDirectory(requestedDistro)).path : desktop.path).then(path => {
                    if (path && rootRef.current?.isConnected && currentDistro.current === requestedDistro) { setDesktopLocation({ distro: requestedDistro, path }); filesChanged(requestedDistro); navigate(path); }
                  }).catch(reason => { if (currentDistro.current === requestedDistro) setToast(reason instanceof Error ? reason.message : "Unable to read this folder"); });
                }}
                className={virtualView === "files" && directory?.path === (item.label === "Desktop" && desktopLocation?.distro === distro ? desktopLocation.path : `${home}/${item.label}`) ? "active" : ""}
              >
                <Icon name={item.icon} />{t(item.label)}
              </button>
            );
          })}
          <button className={isTrash ? "active" : ""} onClick={() => navigate("trash:")}><Icon name="trash" />{t("Trash")}</button>
          <span className="file-sidebar-separator" />
          <button className="file-disk-row" onClick={() => navigate("/")}>
            <Icon name="disk" />
            <span><strong>{status?.wsl.osName || distro}</strong><small>{directory ? t("{0} free", { 0: formatBytes(directory.diskFreeBytes) }) : t("Linux filesystem")}</small></span>
          </button>
          <button onClick={() => navigate("/")}><Icon name="network" />{t("Other Locations")}</button>
        </nav>
      </aside>

      <main className="file-main">
        <div className="file-toolbar">
          <div className="file-nav-buttons">
            <button disabled={historyIndex <= 0} onClick={goBack} aria-label={t("Back")}><Icon name="arrow-left" /></button>
            <button disabled={historyIndex >= history.length - 1} onClick={goForward} aria-label={t("Forward")}><Icon name="arrow-right" /></button>
            <button disabled={!directory?.parent} onClick={() => directory?.parent && navigate(directory.parent)} aria-label={t("Up")}><Icon name="arrow-up" /></button>
          </div>
          {editingPath ? <form className="file-path-entry" onSubmit={event => {
            event.preventDefault();
            if (!pathInput.trim()) return;
            navigate(pathInput.trim()); setEditingPath(false); rootRef.current?.focus();
          }}>
            <input ref={pathInputRef} aria-label={t("Folder path")} placeholder="/home/... / ~/projects" value={pathInput} spellCheck={false} onChange={event => setPathInput(event.target.value)} onKeyDown={event => {
              if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setEditingPath(false); rootRef.current?.focus(); }
            }} />
            <button type="submit" aria-label={t("Go to this path")}><Icon name="arrow-right" /></button>
            <button type="button" aria-label={t("Cancel path entry")} onClick={() => { setEditingPath(false); rootRef.current?.focus(); }}><Icon name="close" /></button>
          </form> : <div className="file-location">
            <div className="file-breadcrumbs">
              {virtualView === "recent" ? <button className="current"><Icon name="recent" />{t("Recently opened")}</button> : virtualView === "starred"
              ? <button className="current"><Icon name="star" />{t("Starred")}</button>
              : breadcrumbs.map((item, index) => (
                <span key={item.path}>
                  {index > 0 ? <Icon name="chevron" /> : null}
                  <button className={index === breadcrumbs.length - 1 ? "current" : ""} onClick={() => navigate(item.path)}>{index === 0 ? <Icon name="home" /> : null}{index === 0 ? t(item.label) : item.label}</button>
                </span>
              ))}
            </div>
            <button onClick={editPath} aria-label={t("Enter folder path")} title={t("Enter a path (Ctrl+L)")}><Icon name="code" /></button>
          </div>}
          <label className="file-search"><Icon name="search" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search this folder")} />{query ? <button onClick={() => setQuery("")} aria-label={t("Clear")}><Icon name="close" /></button> : null}</label>
          <div className="file-view-buttons">
            <button className={view === "grid" ? "active" : ""} onClick={() => setView("grid")} aria-label={t("Icon view")}><Icon name="grid" /></button>
            <button className={view === "list" ? "active" : ""} onClick={() => setView("list")} aria-label={t("List view")}><Icon name="list" /></button>
            <button onClick={() => setReloadKey((current) => current + 1)} aria-label={t("Refresh")}><Icon name="refresh" /></button>
          </div>
        </div>

        <div className="file-actionbar">
          {!isTrash && selected && !selected.isDirectory && selected.type !== "directory" && <button onClick={() => setChoosingApp(selected)}><Icon name="apps" />{t("Open with...")}</button>}
          {virtualView === "recent" ? <>
            <button disabled={!selected} onClick={() => selected && void openEntry(selected)}><Icon name="document" />{t("Open")}</button>
            <button disabled={!selected} onClick={() => selected && locate(selected)}><Icon name="folder" />{t("Locate in folder")}</button>
            <button disabled={!selectedEntries.length} onClick={() => clearRecent(selectedEntries.map(item => item.path))}>{t("Remove from history")}</button>
            <button disabled={!sourceEntries.length} onClick={() => clearRecent()}>{t("Clear history")}</button>
          </> : isTrash ? <>
            <button disabled={!selectedEntries.length || dialogBusy} onClick={() => void restoreItems()}><Icon name="recent" />{t("Restore")}</button>
            <button disabled={!directory?.entries.length || dialogBusy} onClick={() => setDialog({ type: "empty", revision: directory!.revision! })}><Icon name="trash" />{t("Empty Trash")}</button>
          </> : <>
            <button disabled={!isWritableLocation || dialogBusy} onClick={() => setDialog({ type: "new-folder" })}><Icon name="plus" />{t("New Folder")}</button>
            <button disabled={!isWritableLocation || dialogBusy} onClick={() => beginNewFile()} title={t("New file (Ctrl+N)")}><Icon name="document" />{t("New File")}</button>
            <button disabled={!selectedEntries.length || dialogBusy} onClick={() => copySelection("copy")} title="Ctrl+C"><Icon name="copy" />{t("Copy")}</button>
            <button disabled={!selectedEntries.length || !isWritableLocation || dialogBusy} onClick={() => copySelection("move")} title="Ctrl+X">{t("Cut")}</button>
            <button disabled={!canPaste} onClick={() => void paste()} title="Ctrl+V">{t("Paste")}{clipboard?.distro === distro ? ` (${clipboard.items.length})` : ""}</button>
          </>}
          {virtualView !== "recent" && <><label>{t("Sort")}<select value={sort} onChange={(event) => setSort(event.target.value as SortMode)}>
              <option value="name">{t("Name")}</option>
              <option value="modified">{t("Modified")}</option>
              <option value="size">{t("Size")}</option>
            </select>
          </label>
          <label className="file-hidden-toggle"><input type="checkbox" checked={showHidden} onChange={(event) => setShowHidden(event.target.checked)} />{t("Hidden")}</label></>}
          <span title={directory?.path}>{virtualView === "recent" ? t("Recently opened") : virtualView === "starred" ? t("Starred items") : isTrash ? t("Restore or permanently delete") : directory?.path || location}</span>
        </div>

        <section
          className={`file-items ${view}`}
          onContextMenu={(event) => {
            event.preventDefault();
            const bounds = rootRef.current?.getBoundingClientRect();
            setContextMenu({ x: event.clientX - (bounds?.left || 0), y: event.clientY - (bounds?.top || 0), entry: null });
          }}
          onDragOver={event => { if (isWritableLocation && event.dataTransfer.types.includes(FILE_DRAG_TYPE)) event.preventDefault(); }}
          onDrop={event => { if (directory) drop(event, directory.path); }}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setSelectedPaths(new Set());
          }}
        >
          {view === "list" && <div className="file-list-header" aria-hidden="true"><span /><span>{t("Name")}</span><span className="file-item-type">{t("Type")}</span><span>{t("Size")}</span><span className="file-item-date">{virtualView === "recent" ? t("Opened") : t("Modified")}</span></div>}
          {newFile && newFile.distro === distro && newFile.path === directory?.path && virtualView === "files" && !isTrash && <FileCreationRow key={newFile.id} initialType={newFile.type} names={directory.entries.map(entry => entry.name)} unavailable={loading || dialogBusy || !directory.writable} onCancel={() => { setNewFile(null); rootRef.current?.focus(); }} onCreate={(name, type) => createNewFile(newFile, name, type)} />}
          {loading ? <div className="file-state"><i className="feature-spinner" /><span>{t("Reading Linux files...")}</span></div> : null}
          {!loading && error ? <div className="file-state error"><Icon name="shield" /><strong>{t("Folder unavailable")}</strong><span><SystemMessage text={error} /></span><button onClick={() => setReloadKey((current) => current + 1)}>{t("Retry")}</button></div> : null}
          {!loading && !error && visibleEntries.map((entry) => (
            <button
              className={`file-item ${selectedPaths.has(entry.path) ? "selected" : ""} ${cutPaths.has(entry.path) ? "cut" : ""}`}
              key={entry.path}
              title={entry.originalPath || entry.path}
              aria-label={entry.name}
              aria-pressed={selectedPaths.has(entry.path)}
              draggable={!isTrash && virtualView !== "recent" && !dialogBusy}
              onDragStart={event => {
                const entries = selectedPaths.has(entry.path) ? selectedEntries : [entry];
                if (!selectedPaths.has(entry.path)) setSelectedPaths(new Set([entry.path]));
                event.dataTransfer.setData(FILE_DRAG_TYPE, JSON.stringify({ distro, mode: event.ctrlKey || event.metaKey ? "copy" : "move", items: selectFiles(entries) }));
                event.dataTransfer.effectAllowed = "copyMove";
              }}
              onDragOver={event => {
                if ((entry.isDirectory || entry.type === "directory") && isWritableLocation && event.dataTransfer.types.includes(FILE_DRAG_TYPE)) {
                  event.preventDefault(); event.stopPropagation();
                }
              }}
              onDrop={event => { if (entry.isDirectory || entry.type === "directory") drop(event, entry.path); }}
              onClick={(event) => {
                event.stopPropagation();
                selectEntry(entry, event);
              }}
              onDoubleClick={() => void openEntry(entry)}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (!selectedPaths.has(entry.path)) setSelectedPaths(new Set([entry.path]));
                const bounds = rootRef.current?.getBoundingClientRect();
                setContextMenu({
                  x: event.clientX - (bounds?.left || 0),
                  y: event.clientY - (bounds?.top || 0),
                  entry
                });
              }}
            >
              <FileGlyph entry={entry} size={iconScale} />
              <span className="file-item-name">{entry.name}</span>
              {view === "list" ? (
                <>
                  <span className="file-item-type" title={entry.originalPath || ""}>{isTrash ? entry.originalPath || t("Unknown origin") : entry.type === "directory" ? t("Folder") : t(fileCategory(entry))}</span>
                  <span className="file-item-size">{entry.type === "directory" ? "--" : formatBytes(entry.sizeBytes)}</span>
                  <span className="file-item-date">{formatDate(virtualView === "recent" ? (entry as RecentFile).openedAt : isTrash ? entry.trashedAt || 0 : entry.modifiedAt)}</span>
                </>
              ) : null}
            </button>
          ))}
          {!loading && !error && !visibleEntries.length && !newFile ? (
            <div className="file-state"><Icon name={isTrash ? "trash" : virtualView === "recent" ? "recent" : virtualView === "starred" ? "star" : "folder"} /><strong>{virtualView === "recent" ? query ? t("No recent files match this search") : t("No recently opened files") : query ? t("No matching files") : isTrash ? t("Trash is empty") : virtualView === "starred" ? t("No starred files") : t("This folder is empty")}</strong><span>{virtualView === "recent" ? t("Files you successfully open appear here. Nothing is inferred from modification dates.") : query ? t("Search only filters the current folder. Try another keyword.") : t("There are no visible items here.")}</span>{query && <button onClick={() => setQuery("")}>{t("Clear search")}</button>}</div>
          ) : null}
        </section>

        <footer className="file-statusbar">
          <span>{selectedEntries.length ? t("{0} selected", { 0: selectedEntries.length }) : t(visibleEntries.length === 1 ? "{0} item" : "{0} items", { 0: visibleEntries.length })}{directory?.truncated ? t(" of {0} (first 5,000 shown)", { 0: directory.totalEntries }) : ""}{dialogBusy ? t(" - Working...") : ""}</span>
          <span>{directory ? t("{0} free of {1}", { 0: formatBytes(directory.diskFreeBytes), 1: formatBytes(directory.diskTotalBytes) }) : distro}</span>
          <label aria-label={t("Icon size")}><Icon name="grid" /><input type="range" min=".8" max="1.35" step=".05" value={iconScale} onChange={(event) => setIconScale(Number(event.target.value))} /></label>
        </footer>
      </main>

      {contextMenu ? (
        <div
          className="file-context-menu"
          ref={contextMenuRef}
          style={{
            left: Math.max(8, Math.min(contextMenu.x, (rootRef.current?.clientWidth || 220) - 203)),
            top: Math.max(8, Math.min(contextMenu.y, (rootRef.current?.clientHeight || 320) - 302))
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {contextMenu.create ? <FileCreationTypeMenu unavailable={!isWritableLocation || dialogBusy} onBack={hideCreationTypes} onSelect={type => beginNewFile(contextMenu.entry || undefined, type)} /> : contextMenu.entry ? <>
            {virtualView === "recent" ? <>
              <button onClick={() => void openEntry(contextMenu.entry!)}><Icon name="document" />{t("Open")}</button>
              <button onClick={() => { setChoosingApp(contextMenu.entry); setContextMenu(null); }}><Icon name="apps" />{t("Open with...")}</button>
              <button onClick={() => locate(contextMenu.entry!)}><Icon name="folder" />{t("Locate in folder")}</button>
              <button onClick={() => clearRecent(selectedEntries.map(item => item.path))}>{t("Remove from history")}</button>
            </> : isTrash ? <>
              <button disabled={dialogBusy} onClick={() => void restoreItems()}><Icon name="recent" />{t("Restore selected")}</button>
              <button disabled={dialogBusy} className="danger" onClick={() => { setDialog({ type: "delete", entries: selectedEntries }); setContextMenu(null); }}><Icon name="trash" />{t("Delete permanently")}</button>
            </> : <>
              <button onClick={() => void openEntry(contextMenu.entry!)}><Icon name="folder" />{t("Open")}</button>
              {!contextMenu.entry.isDirectory && contextMenu.entry.type !== "directory" && <button onClick={() => { setChoosingApp(contextMenu.entry); setContextMenu(null); }}><Icon name="apps" />{t("Open with...")}</button>}
              {contextMenu.entry.isDirectory || contextMenu.entry.type === "directory" ? <button onClick={() => { onOpenWindow(contextMenu.entry!.path); setContextMenu(null); }}><Icon name="windows" />{t("Open in New Window")}</button>
                : <button onClick={() => { void openNative(contextMenu.entry!); setContextMenu(null); }}><Icon name="apps" />{t("Open in Linux app")}</button>}
              {(contextMenu.entry.isDirectory || contextMenu.entry.type === "directory") && <button data-file-create-trigger aria-haspopup="menu" aria-expanded={false} disabled={!isWritableLocation || dialogBusy} onClick={showCreationTypes}><Icon name="document" />{t("New File")}<Icon name="chevron" /></button>}
              {(contextMenu.entry.isDirectory || contextMenu.entry.type === "directory") && onRunProject ? <button onClick={() => { onRunProject(contextMenu.entry!.path); setContextMenu(null); }}><Icon name="play" />{t("Run project")}</button> : null}
              {(contextMenu.entry.isDirectory || contextMenu.entry.type === "directory") && onAskAssistant ? <button onClick={() => { onAskAssistant(contextMenu.entry!.path); setContextMenu(null); }}><Icon name="spark" />{t("Ask Codex about this project")}</button> : null}
              <button onClick={() => { openTerminal(contextMenu.entry!); setContextMenu(null); }}><Icon name="terminal" />{t("Open in Terminal")}</button>
              {onOpenInCode && <button onClick={() => { onOpenInCode(contextMenu.entry!.path); setContextMenu(null); }}><Icon name="code" />{t("Open in VS Code")}</button>}
              <button onClick={() => copySelection("copy")}><Icon name="copy" />{t("Copy selected")}</button>
              <button disabled={!isWritableLocation} onClick={() => copySelection("move")}>{t("Cut selected")}</button>
              <button disabled={!canPaste} onClick={() => void paste()}>{t("Paste")}</button>
              <span />
              <button onClick={() => toggleFavorite(contextMenu.entry!)}><Icon name="star" />{favoritePaths.has(contextMenu.entry.path) ? t("Unstar") : t("Add to Starred")}</button>
              <button disabled={!isWritableLocation || selectedEntries.length !== 1} onClick={() => { setDialog({ type: "rename", entry: contextMenu.entry! }); setContextMenu(null); }}><Icon name="rename" />{t("Rename")}</button>
              <button disabled={!isWritableLocation || dialogBusy} className="danger" onClick={() => { setDialog({ type: "trash", entries: selectedEntries }); setContextMenu(null); }}><Icon name="trash" />{t("Move to Trash")}</button>
            </>}
            <span />
            <button onClick={() => { navigator.clipboard?.writeText(contextMenu.entry!.originalPath || contextMenu.entry!.path).then(() => setToast("Path copied"), () => setToast("Clipboard access was denied")); setContextMenu(null); }}><Icon name="copy" />{t("Copy Path")}</button>
            <button onClick={() => { setDialog({ type: "properties", entry: contextMenu.entry! }); setContextMenu(null); }}><Icon name="info" />{t("Properties")}</button>
          </> : virtualView === "recent" ? <button disabled={!sourceEntries.length} onClick={() => clearRecent()}>{t("Clear history")}</button> : <>
            <button disabled={!canPaste} onClick={() => void paste()}>{t("Paste")}</button>
            <button data-file-create-trigger aria-haspopup="menu" aria-expanded={false} disabled={!isWritableLocation || dialogBusy} onClick={showCreationTypes}><Icon name="document" />{t("New File")}<Icon name="chevron" /></button>
            <button disabled={!isWritableLocation} onClick={() => { setDialog({ type: "new-folder" }); setContextMenu(null); }}>{t("New Folder")}</button>
            <button onClick={() => { onOpenWindow(isTrash ? "trash:" : directory?.path || "~"); setContextMenu(null); }}>{t("Open in New Window")}</button>
            {!isTrash && onOpenInCode && <button onClick={() => { onOpenInCode(directory?.path || "~"); setContextMenu(null); }}><Icon name="code" />{t("Open in VS Code")}</button>}
          </>}
        </div>
      ) : null}

      {dialog ? <FileDialog dialog={dialog} busy={dialogBusy} onClose={() => { if (!dialogBusy) setDialog(null); }} onSubmit={(value) => void submitDialog(value)} /> : null}
      {choosingApp && <FileOpenDialog key={choosingApp.path} path={choosingApp.path} allowCode={Boolean(onOpenInCode)} onClose={() => setChoosingApp(null)} onOpen={opener => { const entry = choosingApp; setChoosingApp(null); openUsing(entry, opener); }} />}
      {toast ? <div className="file-toast" role="status"><SystemMessage text={toast} kind="status" /></div> : null}
    </div>
  );
}
