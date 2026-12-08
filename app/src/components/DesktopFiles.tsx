import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { ensureDesktopDirectory, getDesktopDirectory, getFileInfo, mutateFiles, openFile } from "../lib/api";
import { FILE_DRAG_TYPE, FILES_CHANGED, filesChanged, getFileClipboard, selectFiles, setFileClipboard, useFileClipboard, type FileClipboard } from "../lib/fileClipboard";
import { getFileOpening } from "../lib/file-opening";
import { recordRecentFile } from "../lib/workbench";
import { t } from "../lib/i18n";
import { useDialog } from "../lib/useDialog";
import { fileOpener } from "../../shared/file-opening.mjs";
import { fileCreationError, fileCreationType, type FileCreationTypeId } from "../../shared/file-creation.mjs";
import type { DirectoryEntry, DirectoryPayload, FileAction, FileActionResult, FileSelection } from "../types";
import type { DialogState } from "./FileManager";
import { FileCreationRow, FileCreationTypeMenu } from "./FileCreationRow";
import { FileOpenDialog, type ConcreteFileOpener } from "./FileOpenDialog";
import { Icon } from "./Icon";
import { SystemMessage } from "./SystemMessage";

const FileDialog = lazy(() => import("./FileManager").then(module => ({ default: module.FileDialog })));

function DesktopFileCreation({ type, names, busy, onCancel, onCreate }: {
  type: FileCreationTypeId; names: string[]; busy: boolean; onCancel: () => void;
  onCreate: (name: string, type: FileCreationTypeId) => Promise<string | null>;
}) {
  const root = useDialog(onCancel, busy);
  return <div className="file-dialog-backdrop" ref={root} onPointerDown={onCancel}>
    <section className="file-dialog desktop-file-create" role="dialog" aria-modal="true" aria-label={t("New File")} onPointerDown={event => event.stopPropagation()}>
      <header><Icon name="document" /><strong>{t("New File")}</strong><small>{t("Create on the Linux desktop")}</small></header>
      <FileCreationRow names={names} unavailable={busy} initialType={type} onCancel={onCancel} onCreate={onCreate} />
    </section>
  </div>;
}

export function useDesktopFiles({ distro, enabled, onOpenFiles, onPreviewFile, onOpenInCode, onCreated }: {
  distro?: string | null; enabled: boolean; onOpenFiles: (path: string, forceNew?: boolean) => void;
  onPreviewFile: (path: string) => void; onOpenInCode: (path: string) => void; onCreated: (path: string) => void;
}) {
  const [directory, setDirectory] = useState<DirectoryPayload | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState(false), [selected, setSelected] = useState(new Set<string>()), [busy, setBusy] = useState(false), [toast, setToast] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; entry: DirectoryEntry | null; types?: boolean } | null>(null);
  const [creation, setCreation] = useState<{ id: string; type: FileCreationTypeId } | null>(null), [dialog, setDialog] = useState<DialogState>(null), [choosing, setChoosing] = useState<DirectoryEntry | null>(null);
  const mounted = useRef(true), working = useRef(false), opening = useRef(false), anchor = useRef("");
  const menuRoot = useRef<HTMLDivElement>(null), reload = useRef<() => void>(() => {});
  const latest = useRef({ directory, distro, onOpenFiles, onPreviewFile, onOpenInCode, onCreated }); latest.current = { directory, distro, onOpenFiles, onPreviewFile, onOpenInCode, onCreated };
  const clipboard = useFileClipboard();
  const entries = (directory?.entries || []).filter(entry => hidden || !entry.hidden);
  const selectedEntries = entries.filter(entry => selected.has(entry.path));
  const writable = Boolean(directory?.writable) && !loading && !error && Boolean(distro);
  const canPaste = writable && !busy && clipboard?.distro === distro;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!distro) { setLoading(false); return; }
    let active = true, pending = false, queued = false, signature = "";
    const load = async (force = false) => {
      if (!active || document.hidden || !enabled) return;
      if (pending) { queued ||= force; return; }
      pending = true;
      try {
        const result = await getDesktopDirectory(distro);
        if (!active) return;
        if (!Array.isArray(result.entries) || typeof result.path !== "string") throw new Error("Unable to read this folder");
        const next = JSON.stringify([result.path, result.writable, result.exists, result.entries.map(item => [item.path, item.identity, item.sizeBytes, item.modifiedAt])]);
        if (next !== signature) { signature = next; setDirectory(result); setSelected(current => new Set([...current].filter(path => result.entries.some(item => item.path === path)))); }
        setError("");
      } catch (reason) { if (active) setError(reason instanceof Error ? reason.message : "Unable to read this folder"); }
      finally { pending = false; if (active) { setLoading(false); if (queued) { queued = false; void load(); } } }
    };
    reload.current = () => void load(true);
    const changed = (event: Event) => { if ((event as CustomEvent).detail === distro) void load(true); };
    const visible = () => { if (!document.hidden) void load(true); };
    void load(); const timer = window.setInterval(load, 10000);
    window.addEventListener(FILES_CHANGED, changed); document.addEventListener("visibilitychange", visible);
    return () => { active = false; clearInterval(timer); window.removeEventListener(FILES_CHANGED, changed); document.removeEventListener("visibilitychange", visible); };
  }, [distro, enabled]);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => { if (!menuRoot.current?.contains(event.target as Node)) setMenu(null); };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [Boolean(menu)]);
  useLayoutEffect(() => {
    const node = menuRoot.current;
    if (!menu || !node) return;
    node.style.left = `${Math.max(8, Math.min(menu.x, window.innerWidth - node.offsetWidth - 8))}px`;
    node.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight - node.offsetHeight - 8))}px`;
    node.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [menu]);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 8000); return () => clearTimeout(timer); }, [toast]);

  const refresh = useCallback(() => reload.current(), []);
  function cancel() { if (!working.current) { setCreation(null); setDialog(null); } }
  function create(type: FileCreationTypeId) { if (writable && !working.current) { setMenu(null); setCreation({ id: crypto.randomUUID(), type }); } }
  async function mutate(input: { action: FileAction; path?: string; name?: string; content?: string; destination?: string; items?: FileSelection[] }) {
    if (!writable || working.current || !distro) return null;
    working.current = true; setBusy(true); setToast(""); setMenu(null);
    try {
      const result = await mutateFiles(input, distro); filesChanged(distro);
      if (mounted.current) setToast(result.message);
      return result;
    } catch (reason) { if (mounted.current) setToast(reason instanceof Error ? reason.message : "File operation failed"); return null; }
    finally { working.current = false; if (mounted.current) setBusy(false); }
  }
  async function openUsing(entry: DirectoryEntry, opener: ConcreteFileOpener | "ask") {
    setMenu(null);
    if (opener === "ask") setChoosing(entry);
    else if (opener === "builtin") latest.current.onPreviewFile(entry.path);
    else if (opener === "vscode") latest.current.onOpenInCode(entry.path);
    else if (distro) {
      try { const result = await openFile(entry.path, distro); if (mounted.current) setToast(result.message); const info = await getFileInfo(entry.path, distro); recordRecentFile(distro, info); }
      catch (reason) { if (mounted.current) setToast(reason instanceof Error ? reason.message : "Unable to open the file"); }
    }
  }
  async function open(entry: DirectoryEntry) {
    setMenu(null);
    if (entry.isDirectory || entry.type === "directory") { onOpenFiles(entry.path, true); return; }
    if (opening.current || !distro) return;
    opening.current = true;
    try { const info = await getFileInfo(entry.path, distro); if (mounted.current) void openUsing(entry, fileOpener(getFileOpening(), entry.path, info.kind)); }
    catch (reason) { if (mounted.current) setToast(reason instanceof Error ? reason.message : "Unable to open the file"); }
    finally { opening.current = false; }
  }
  async function openFolder() {
    if (!distro || working.current) return;
    setMenu(null);
    try {
      const path = directory?.exists === false ? (await ensureDesktopDirectory(distro)).path : directory?.path;
      if (mounted.current && path) { filesChanged(distro); onOpenFiles(path, true); }
    } catch (reason) { if (mounted.current) setToast(reason instanceof Error ? reason.message : "File operation failed"); }
  }
  function copy(mode: "copy" | "move") {
    if (!distro || !selectedEntries.length || mode === "move" && !writable) return;
    if (selectedEntries.length > 256) { setToast("Select between 1 and 256 items"); return; }
    setFileClipboard({ distro, mode, items: selectFiles(selectedEntries) }); setMenu(null);
    setToast(t(mode === "move" ? "{0} item(s) cut. Open a destination and paste." : "{0} item(s) copied. Open a destination and paste.", { 0: selectedEntries.length }));
  }
  async function paste(value = clipboard, destination = "desktop:") {
    if (!value || value.distro !== distro || !["move", "copy"].includes(value.mode) || !Array.isArray(value.items)) return;
    if (!value.items.length || value.items.length > 256) { setToast("Select between 1 and 256 items"); return; }
    const result = await mutate({ action: value.mode, items: value.items, destination });
    if (result && value.mode === "move" && getFileClipboard() === value) {
      const done = new Set(result.completed?.map(item => item.source)), remaining = value.items.filter(item => !done.has(item.path));
      setFileClipboard(remaining.length ? { ...value, items: remaining } : null);
    }
  }
  async function submitDialog(name?: string) {
    if (!dialog) return;
    if ((dialog.type === "new-folder" || dialog.type === "rename") && name) {
      const invalid = fileCreationError(name, (directory?.entries || []).filter(item => dialog.type !== "rename" || item.path !== dialog.entry.path).map(item => item.name));
      if (invalid) { setToast(invalid); return; }
    }
    let result: FileActionResult | null = null;
    if (dialog.type === "new-folder") result = await mutate({ action: "create-folder", path: "desktop:", name });
    else if (dialog.type === "rename") result = await mutate({ action: "rename", items: selectFiles([dialog.entry]), name });
    else if (dialog.type === "trash") result = await mutate({ action: "trash", items: selectFiles(dialog.entries) });
    if (result && mounted.current && (result.ok || result.completed?.length)) { setDialog(null); setSelected(new Set()); if (result.path) latest.current.onCreated(result.path); }
  }
  function select(entry: DirectoryEntry, event: MouseEvent) {
    if (event.shiftKey && anchor.current) {
      const start = entries.findIndex(item => item.path === anchor.current), end = entries.indexOf(entry);
      if (start >= 0) { setSelected(new Set(entries.slice(Math.min(start, end), Math.max(start, end) + 1).map(item => item.path))); return; }
    }
    anchor.current = entry.path;
    setSelected(current => { if (!event.ctrlKey && !event.metaKey) return new Set([entry.path]); const next = new Set(current); if (next.has(entry.path)) next.delete(entry.path); else next.add(entry.path); return next; });
  }
  function context(event: MouseEvent, entry: DirectoryEntry | null) {
    event.preventDefault(); event.stopPropagation();
    if (entry && !selected.has(entry.path)) setSelected(new Set([entry.path]));
    else if (!entry) setSelected(new Set());
    setMenu({ x: event.clientX, y: event.clientY, entry });
  }
  function drop(event: DragEvent, destination = "desktop:") {
    if (!writable || !event.dataTransfer.types.includes(FILE_DRAG_TYPE)) return;
    event.preventDefault(); event.stopPropagation();
    try { const raw = event.dataTransfer.getData(FILE_DRAG_TYPE); if (raw.length > 128 * 1024) throw new Error(); const data = JSON.parse(raw) as FileClipboard; if (data.distro !== distro) { setToast("File transfers must stay in the same distribution."); return; } void paste(data, destination); }
    catch { setToast("Invalid file drag data"); }
  }
  function key(event: KeyboardEvent) {
    if (event.defaultPrevented || creation || dialog || choosing || event.nativeEvent.isComposing || (event.target as HTMLElement).closest("input,textarea,select,[contenteditable=true]")) return;
    const letter = event.key.toLowerCase(), control = event.ctrlKey || event.metaKey;
    if (event.key === "F5") { event.preventDefault(); refresh(); }
    else if (event.key === "Escape") { setMenu(null); setSelected(new Set()); }
    else if (control && letter === "h") { event.preventDefault(); setHidden(value => !value); }
    else if (control && letter === "a") { event.preventDefault(); setSelected(new Set(entries.map(item => item.path))); }
    else if (control && letter === "n" && writable) { event.preventDefault(); if (event.shiftKey) setDialog({ type: "new-folder" }); else create("custom"); }
    else if (control && (letter === "c" || letter === "x") && selectedEntries.length) { event.preventDefault(); copy(letter === "c" ? "copy" : "move"); }
    else if (control && letter === "v" && canPaste) { event.preventDefault(); void paste(); }
    else if (event.key === "Delete" && selectedEntries.length && writable) { event.preventDefault(); setDialog({ type: "trash", entries: selectedEntries }); }
    else if (event.key === "F2" && selectedEntries.length === 1 && writable) { event.preventDefault(); setDialog({ type: "rename", entry: selectedEntries[0] }); }
    else if (event.key === "Enter" && selectedEntries.length === 1) { event.preventDefault(); void open(selectedEntries[0]); }
  }
  const overlays = createPortal(<>
    {menu && <div className="file-context-menu desktop-file-context" ref={menuRoot} role="menu" aria-label={t("Desktop file menu")} style={{ left: menu.x, top: menu.y }} onPointerDown={event => event.stopPropagation()} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }} onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setMenu(null); }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) { event.preventDefault(); const buttons = [...menuRoot.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")], index = buttons.indexOf(document.activeElement as HTMLButtonElement); buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus(); }
    }}>
      {menu.types ? <FileCreationTypeMenu unavailable={!writable || busy} onBack={() => setMenu(current => current ? { ...current, types: false } : null)} onSelect={create} /> : <>
        {menu.entry ? <>
          <button onClick={() => void open(menu.entry!)}><Icon name="folder" />{t("Open")}</button>
          {!menu.entry.isDirectory && <button onClick={() => { setChoosing(menu.entry); setMenu(null); }}><Icon name="apps" />{t("Open with...")}</button>}
          <button onClick={() => { onOpenInCode(menu.entry!.path); setMenu(null); }}><Icon name="code" />{t("Open in VS Code")}</button>
          <button onClick={() => copy("copy")}><Icon name="copy" />{t("Copy selected")}</button>
          <button disabled={!writable || busy} onClick={() => copy("move")}>{t("Cut selected")}</button>
          <button disabled={!writable || busy || selectedEntries.length !== 1} onClick={() => { setDialog({ type: "rename", entry: menu.entry! }); setMenu(null); }}><Icon name="rename" />{t("Rename")}</button>
          <button disabled={!writable || busy} className="danger" onClick={() => { setDialog({ type: "trash", entries: selectedEntries }); setMenu(null); }}><Icon name="trash" />{t("Move to Trash")}</button>
          <button onClick={() => { setDialog({ type: "properties", entry: menu.entry! }); setMenu(null); }}><Icon name="info" />{t("Properties")}</button><span />
        </> : <>
          <button data-file-create-trigger disabled={!writable || busy} aria-haspopup="menu" onClick={() => setMenu(current => current ? { ...current, types: true } : null)}><Icon name="document" />{t("New File")}<Icon name="chevron" /></button>
          <button disabled={!writable || busy} onClick={() => { setDialog({ type: "new-folder" }); setMenu(null); }}><Icon name="folder" />{t("New Folder")}</button>
          <button disabled={!canPaste} onClick={() => void paste()}><Icon name="copy" />{t("Paste")}</button><span />
        </>}
        <button disabled={!directory || busy} onClick={() => void openFolder()}><Icon name="folder" />{t("Open desktop folder")}</button>
        <button onClick={() => { refresh(); setMenu(null); }}><Icon name="refresh" />{t("Refresh")}</button>
        <button onClick={() => { setHidden(value => !value); setMenu(null); }}>{t(hidden ? "Hide hidden files" : "Show hidden files")}</button>
      </>}
    </div>}
    {(creation || dialog || choosing) && <div className="desktop-dialog-layer" onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}><Suspense fallback={<div className="file-dialog-backdrop" role="status">{t("Loading...")}</div>}>
      {creation && <DesktopFileCreation key={creation.id} type={creation.type} names={(directory?.entries || []).map(item => item.name)} busy={busy} onCancel={cancel} onCreate={async (name, type) => {
        const id = creation.id, result = await mutate({ action: "create-file", path: "desktop:", name, content: fileCreationType(type).content });
        if (!result?.ok || !result.path) return result?.message || "File operation failed";
        if (mounted.current && creation.id === id) { setCreation(null); if (name.startsWith(".")) setHidden(true); latest.current.onCreated(result.path); void open({ name, path: result.path, type: "file", kind: "file", sizeBytes: 0, modifiedAt: Date.now(), hidden: name.startsWith(".") }); }
        return null;
      }} />}
      {dialog && <FileDialog key={dialog.type} dialog={dialog} busy={busy} onClose={cancel} onSubmit={value => void submitDialog(value)} />}
      {choosing && <FileOpenDialog key={choosing.path} path={choosing.path} onClose={() => setChoosing(null)} onOpen={opener => { const entry = choosing; setChoosing(null); void openUsing(entry, opener); }} />}
    </Suspense></div>}
    {toast && <div className="desktop-files-toast" role="status"><SystemMessage text={toast} /><button onClick={() => setToast("")}>{t("Close")}</button></div>}
  </>, document.body);
  return { directory, entries, error, loading, selected, selectedEntries, writable, busy, overlays, select, context, open, openFolder, refresh, drop, key,
    clear: () => { setSelected(new Set()); setMenu(null); }, dragItems: (entry: DirectoryEntry) => selectFiles(selected.has(entry.path) ? selectedEntries : [entry]) };
}
