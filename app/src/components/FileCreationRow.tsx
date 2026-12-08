import { useEffect, useId, useRef, useState } from "react";
import { changeFileCreationType, FILE_CREATION_TYPES, fileCreationError, fileCreationName, fileCreationType, fileCreationTypeFromName, type FileCreationTypeId } from "../../shared/file-creation.mjs";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";
import { SystemMessage } from "./SystemMessage";

export function FileCreationTypeMenu({ unavailable, onSelect, onBack }: {
  unavailable: boolean; onSelect: (type: FileCreationTypeId) => void; onBack: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.querySelector<HTMLButtonElement>(".file-create-type-option:not(:disabled)")?.focus(); }, []);
  return <div className="file-create-type-menu" role="menu" aria-label={t("Choose file type")} ref={root} onKeyDown={event => {
    if (event.key === "Escape" || event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); onBack(); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const buttons = [...root.current!.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')];
    if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }}>
    <header><button type="button" onClick={onBack} aria-label={t("Back to file menu")}><Icon name="arrow-left" /></button><strong>{t("Choose file type")}</strong></header>
    {FILE_CREATION_TYPES.map(type => <button className="file-create-type-option" data-file-type={type.id} role="menuitem" type="button" key={type.id} disabled={unavailable} onClick={() => onSelect(type.id)}><Icon name={type.id === "custom" || type.id === "text" || type.id === "markdown" ? "document" : "code"} /><span>{t(type.label)}</span>{type.extension && <code>{type.extension}</code>}</button>)}
  </div>;
}

export function FileCreationRow({ names, unavailable, initialType, onCreate, onCancel }: {
  names: string[]; unavailable: boolean; initialType: FileCreationTypeId; onCreate: (name: string, type: FileCreationTypeId) => Promise<string | null>; onCancel: () => void;
}) {
  const [name, setName] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [typeId, setTypeId] = useState(initialType);
  const type = fileCreationType(typeId), fullName = fileCreationName(name, typeId);
  const input = useRef<HTMLInputElement>(null), submitting = useRef(false), mounted = useRef(true);
  const description = useId();
  useEffect(() => { mounted.current = true; input.current?.focus(); return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (!busy) input.current?.focus(); }, [busy]);
  return <form className="file-create-row" aria-label={t("New File")} aria-busy={busy} onContextMenu={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()} onKeyDown={event => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) { if (event.key === "Enter") event.preventDefault(); return; }
    if (event.key === "Escape" && !submitting.current) { event.preventDefault(); onCancel(); }
  }} onSubmit={async event => {
    event.preventDefault();
    if (submitting.current || unavailable) return;
    const invalid = fileCreationError(name) || fileCreationError(fullName, names);
    if (invalid) { setError(invalid); input.current?.focus(); return; }
    submitting.current = true; setBusy(true); setError("");
    try { const result = await onCreate(fullName, typeId); if (mounted.current && result) setError(result); }
    catch { if (mounted.current) setError("File operation failed"); }
    finally { submitting.current = false; if (mounted.current) setBusy(false); }
  }}>
    <Icon name="document" />
    <label className="file-create-name"><span>{t("File name")}</span><input ref={input} value={name} disabled={busy} aria-invalid={Boolean(error)} aria-describedby={description} placeholder={t(type.extension ? "File name, extension is added automatically" : "File name, for example notes.md")} spellCheck={false} autoComplete="off" onChange={event => {
      const value = event.target.value; setName(value); setError("");
      const inferred = fileCreationTypeFromName(value); if (typeId !== "custom" && inferred) setTypeId(inferred);
    }} /></label>
    <button className="icon-button" type="submit" disabled={busy || unavailable} aria-label={t("Create file")} title={t("Create file")}><Icon name="plus" /></button>
    <button className="icon-button" type="button" disabled={busy} onClick={onCancel} aria-label={t("Cancel new file")} title={t("Cancel new file")}><Icon name="close" /></button>
    <label className="file-create-type"><span>{t("File type")}</span><select aria-label={t("File type")} value={typeId} disabled={busy} onChange={event => {
      const next = fileCreationType(event.target.value); setName(changeFileCreationType(name, typeId, next.id)); setTypeId(next.id); setError("");
    }}>{FILE_CREATION_TYPES.map(item => <option value={item.id} key={item.id}>{t(item.label)}{item.extension ? ` (${item.extension})` : ""}</option>)}</select></label>
    {name && <div className="file-create-preview"><span>{t("File to create")}</span><code data-i18n-content="name">{fullName}</code></div>}
    <div id={description} className={`file-create-hint ${error ? "error" : ""}`} role={error ? "alert" : undefined}>{error ? <SystemMessage text={error} /> : t(busy ? "Working..." : "Enter to create and open; Esc to cancel.")}</div>
  </form>;
}
