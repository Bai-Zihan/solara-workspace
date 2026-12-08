import { t } from "../lib/i18n";
import { SystemMessage } from "./SystemMessage";
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { fileContentUrl, getFileInfo, openFile, saveFile } from "../lib/api";
import { filesChanged } from "../lib/fileClipboard";
import { discardDraft, flushDraft, loadDraft, stageDraft, subscribeDraft, type DraftStatus } from "../lib/drafts";
import { recordRecentFile } from "../lib/workbench";
import type { EditorDraft } from "../../shared/work-state.mjs";
import type { EditorPosition } from "./CodeEditor";
import type { FilePreviewPayload, StatusPayload } from "../types";
import { Icon } from "./Icon";
import "./file-tools.css";
import { FileOpenDialog, type ConcreteFileOpener } from "./FileOpenDialog";
const CodeEditor = lazy(() => import("./CodeEditor").then(module => ({ default: module.CodeEditor })));

class EditorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function FilePreview({ status, path, refreshToken, onDirtyChange, onLocationChange, onClose, onOpenInCode }: {
  status: StatusPayload | null;
  path: string;
  refreshToken: number;
  onDirtyChange: (dirty: boolean) => void;
  onLocationChange: (path: string, title: string) => void;
  onClose: () => void;
  onOpenInCode?: (path: string) => void;
}) {
  const distro = status?.wsl.defaultDistro;
  const [file, setFile] = useState<FilePreviewPayload | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [mediaError, setMediaError] = useState(false);
  const [choosingApp, setChoosingApp] = useState(false);
  const [recovery, setRecovery] = useState<EditorDraft | null>(null);
  const [draftStatus, setDraftStatus] = useState<DraftStatus>({ saving: false, savedAt: 0, error: "" });
  const [draftError, setDraftError] = useState("");
  const [conflict, setConflict] = useState(false), [showDisk, setShowDisk] = useState(false);
  const [restorePosition, setRestorePosition] = useState<(EditorPosition & { token: number }) | undefined>();
  const position = useRef<EditorPosition>({ anchor: 0, head: 0, scrollTop: 0 });
  const baseVersion = useRef("");
  const fileRef = useRef(file), textRef = useRef(text), loading = useRef(false), request = useRef(0);
  const loaded = useRef({ path: "", distro: "", refreshToken: -1 });
  fileRef.current = file; textRef.current = text;
  const dirty = file?.kind === "text" && text !== file.content;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const callbacks = useRef({ onDirtyChange, onLocationChange });
  callbacks.current = { onDirtyChange, onLocationChange };

  const load = useCallback(async (revert = false) => {
    if (!distro || loading.current || (dirtyRef.current || revert && recovery) && !window.confirm(t("Discard unsaved changes and reload this file?"))) return;
    const serial = ++request.current;
    loading.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await getFileInfo(path, distro);
      if (request.current !== serial) return;
      let draft: EditorDraft | null = null;
      setDraftError("");
      if (result.kind === "text") {
        try {
          if (revert || dirtyRef.current) await discardDraft(distro, result.path);
          else {
            draft = await loadDraft(distro, result.path);
            if (draft?.text === result.content) { await discardDraft(distro, result.path); draft = null; }
          }
        } catch { setDraftError("Could not read or discard the recovery draft. It has not been silently replaced."); }
      }
      if (request.current !== serial) return;
      loaded.current = { path: result.path, distro, refreshToken };
      baseVersion.current = result.version;
      textRef.current = result.content || ""; dirtyRef.current = false;
      setFile(result);
      setText(result.content || "");
      setRecovery(draft);
      setConflict(false); setShowDisk(false);
      setMessage("");
      setMediaError(false);
      if (!recordRecentFile(distro, result)) setMessage("Opened, but recent file history could not be saved.");
      callbacks.current.onLocationChange(result.path, result.name);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to preview file"); }
    finally { if (request.current === serial) { loading.current = false; setBusy(false); } }
  }, [path, distro, refreshToken, recovery]);

  const loadRef = useRef(load); loadRef.current = load;
  useEffect(() => {
    if (loaded.current.path === path && loaded.current.distro === distro && loaded.current.refreshToken === refreshToken) return;
    void loadRef.current();
    return () => { request.current++; loading.current = false; };
  }, [path, distro, refreshToken]);
  useEffect(() => file?.kind === "text" && distro ? subscribeDraft(distro, file.path, setDraftStatus) : undefined, [distro, file?.path, file?.kind]);
  useEffect(() => { callbacks.current.onDirtyChange(Boolean(dirty)); }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty]);

  function stage(value: string) {
    if (!fileRef.current || !distro) return;
    stageDraft({ version: 1, distro, path: fileRef.current.path, baseVersion: baseVersion.current, text: value, updatedAt: Date.now(), ...position.current });
  }
  function changeText(value: string) {
    textRef.current = value; dirtyRef.current = value !== fileRef.current?.content;
    setText(value); setMessage("");
    if (dirtyRef.current) stage(value);
    else if (fileRef.current && distro) void discardDraft(distro, fileRef.current.path).catch(() => setDraftError("Could not save the recovery draft. Keep this window open and save to Linux."));
  }
  function changePosition(value: EditorPosition) {
    position.current = value;
    if (dirtyRef.current) stage(textRef.current);
  }
  async function restoreDraft() {
    if (!recovery || !file) return;
    baseVersion.current = recovery.baseVersion;
    position.current = { anchor: recovery.anchor, head: recovery.head, scrollTop: recovery.scrollTop };
    setConflict(recovery.baseVersion !== file.version); setRecovery(null);
    setRestorePosition({ ...position.current, token: Date.now() });
    changeText(recovery.text);
  }
  async function forgetDraft() {
    if (!file || !distro || !window.confirm(t("Discard this local recovery draft? The Linux file will not be changed."))) return;
    try { await discardDraft(distro, file.path); setRecovery(null); setDraftError(""); } catch { setDraftError("Could not save the recovery draft. Keep this window open and save to Linux."); }
  }
  function acknowledgeConflict() {
    if (!file || !window.confirm(t("Have you compared the disk version and merged any changes you need? Saving will replace that version with your editor contents."))) return;
    baseVersion.current = file.version; setConflict(false); setShowDisk(false); stage(textRef.current);
  }
  async function save(): Promise<boolean> {
    if (!file || busy || recovery || conflict) return false;
    if (!dirty) return true;
    if (!file.editable) return false;
    setBusy(true);
    setError("");
    try {
      const result = await saveFile(file.path, text, baseVersion.current, distro);
      baseVersion.current = result.version; dirtyRef.current = false;
      // Vim's :wq continuation must see the saved window state before closing.
      flushSync(() => { setFile(result); callbacks.current.onDirtyChange(false); });
      setMessage("Saved to Linux");
      if (distro) { try { await discardDraft(distro, result.path); setDraftError(""); } catch { setDraftError("Saved to Linux, but the old recovery draft could not be removed."); } }
      filesChanged(distro);
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Save failed");
      try { const latest = await getFileInfo(file.path, distro); if (latest.kind === "text" && latest.version !== baseVersion.current) { setFile(latest); setConflict(true); } } catch { /* Keep both the editor buffer and its original disk version. */ }
      if (distro) void flushDraft(distro, file.path).catch(() => {});
      return false;
    }
    finally { setBusy(false); }
  }

  async function openNative() {
    if (!file || dirty && !window.confirm(t("The Linux app will open the saved version, without your unsaved edits. Continue?"))) return;
    try { setMessage((await openFile(file.path, distro)).message); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to open Linux app"); }
  }

  function openUsing(opener: ConcreteFileOpener) {
    setChoosingApp(false);
    if (!file || opener === "builtin") return;
    if (opener === "linux") { void openNative(); return; }
    if (dirty && !window.confirm(t("The Linux app will open the saved version, without your unsaved edits. Continue?"))) return;
    onOpenInCode?.(file.path);
  }

  const contentUrl = file ? fileContentUrl(file.path, distro) : "";
  return <div className="file-preview" onKeyDown={event => {
    if (event.defaultPrevented || (event.target as HTMLElement).closest(".cm-editor")) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void save(); }
  }}>
    <div className="preview-toolbar">
      <span title={file?.path || path}><Icon name="document" /><span data-i18n-content="name">{file?.name || path}{dirty ? " *" : ""}</span>{dirty && <small role="status">{draftStatus.saving ? t("Saving recovery draft...") : draftStatus.savedAt && !draftStatus.error ? t("Recovery draft saved locally") : t("Recovery draft not saved yet")}</small>}</span>
      {file?.kind === "text" && <>
        <button disabled={!dirty || !file.editable || busy || conflict || Boolean(recovery)} onClick={() => void save()}>{t("Save")}</button>
        <button disabled={!dirty && !recovery || busy} onClick={() => void load(true)}>{t("Revert")}</button>
      </>}
      <button disabled={!file || busy} onClick={() => void openNative()}>{t("Open in Linux app")}</button>
      <button disabled={!file || busy} onClick={() => setChoosingApp(true)}>{t("Open with...")}</button>
      {file && <a href={fileContentUrl(file.path, distro, true)} download={file.name}>{t("Download")}</a>}
    </div>
    {error && <div className="preview-notice error" role="alert"><SystemMessage text={error} /><button disabled={busy} onClick={() => void load(true)}>{t("Reload from disk")}</button></div>}
    {(draftError || draftStatus.error) && <div className="preview-notice error" role="alert">{t(draftStatus.error || draftError)}</div>}
    {recovery && <div className="preview-notice recovery" role="status"><span>{t("A local recovery draft is available. The Linux file has not been changed.")}{recovery.baseVersion !== file?.version ? ` ${t("The disk version has changed since this draft.")}` : ""}</span><button disabled={busy} onClick={() => void restoreDraft()}>{t("Restore draft")}</button><button disabled={busy} onClick={() => void forgetDraft()}>{t("Discard draft")}</button></div>}
    {conflict && <div className="preview-notice recovery" role="alert"><span>{t("The disk version changed. Compare and merge before saving; your draft is kept locally.")}</span><button onClick={() => setShowDisk(value => !value)}>{showDisk ? t("Hide disk version") : t("View disk version")}</button><button onClick={acknowledgeConflict}>{t("I have reviewed and merged")}</button></div>}
    {conflict && showDisk && <textarea className="disk-compare" aria-label={t("Current disk contents")} readOnly value={file?.content || ""} />}
    {mediaError && <div className="preview-notice error" role="alert">{t("Your browser cannot decode this format. Open in a Linux application or download the original file.")}</div>}
    {!file && busy && <div className="file-state"><i className="feature-spinner" />{t("Reading Linux file...")}</div>}
    {file?.kind === "text" && <EditorBoundary key={file.path} fallback={<>
      <div className="preview-notice" role="status">{t("Syntax editor unavailable. Plain text editing is still available.")}</div>
      <textarea className="file-editor" aria-label={t("File contents")} value={text} readOnly={!file.editable || busy || Boolean(recovery)} spellCheck={false} onChange={event => changeText(event.target.value)} />
    </>}><Suspense fallback={<div className="feature-state">{t("Loading editor...")}</div>}><CodeEditor path={file.path} value={text} readOnly={!file.editable || busy || Boolean(recovery)} onChange={changeText} onSave={save} onClose={onClose} onPosition={changePosition} restorePosition={restorePosition} /></Suspense></EditorBoundary>}
    {file?.kind === "image" && <div className="media-preview"><img src={contentUrl} alt={file.name} onError={() => setMediaError(true)} /></div>}
    {file?.kind === "video" && <div className="media-preview"><video src={contentUrl} controls preload="metadata" onError={() => setMediaError(true)} /></div>}
    {file?.kind === "audio" && <div className="media-preview audio"><Icon name="music" /><strong>{file.name}</strong><audio src={contentUrl} controls preload="metadata" onError={() => setMediaError(true)} /></div>}
    {file?.kind === "pdf" && <iframe className="pdf-preview" title={file.name} src={contentUrl} />}
    {file && (file.kind === "binary" || file.kind === "large-text") && <div className="file-state"><Icon name="document" /><strong>{file.kind === "large-text" ? t("Too large for the built-in editor") : t("No built-in preview for this format")}</strong><span>{t("Open with an installed Linux application or download the original file. Executable files are never run automatically.")}</span></div>}
    <footer className="preview-status"><span>{message ? <SystemMessage text={message} kind="status" /> : (file?.kind === "text" ? file.editable ? t("UTF-8 - :w or Ctrl+S to save") : t("Read-only file") : file?.mime || t("File preview"))}</span><span>{file ? `${(file.sizeBytes / 1024).toFixed(1)} KB${dirty ? t(" - Unsaved changes") : ""}` : ""}</span></footer>
    {choosingApp && file && <FileOpenDialog path={file.path} allowCode={Boolean(onOpenInCode)} onClose={() => setChoosingApp(false)} onOpen={openUsing} />}
  </div>;
}
