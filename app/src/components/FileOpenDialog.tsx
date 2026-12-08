import { useState } from "react";
import { fileExtension, NO_EXTENSION, type FileOpener } from "../../shared/file-opening.mjs";
import { t } from "../lib/i18n";
import { FILE_OPENER_LABELS, getFileOpening, saveFileOpening } from "../lib/file-opening";
import { useDialog } from "../lib/useDialog";
import { Icon } from "./Icon";

export type ConcreteFileOpener = Exclude<FileOpener, "ask">;

export function FileOpenDialog({ path, onClose, onOpen, allowCode = true }: {
  path: string; onClose: () => void; onOpen: (opener: ConcreteFileOpener) => void; allowCode?: boolean;
}) {
  const extension = fileExtension(path);
  const [opener, setOpener] = useState<ConcreteFileOpener>(() => {
    const preferred = getFileOpening().extensions[extension];
    return preferred && preferred !== "ask" && (allowCode || preferred !== "vscode") ? preferred : "builtin";
  });
  const [remember, setRemember] = useState(false), [error, setError] = useState("");
  const root = useDialog(onClose);
  return <div className="file-dialog-backdrop" ref={root} onPointerDown={onClose}>
    <form className="file-dialog file-open-dialog" role="dialog" aria-modal="true" aria-label={t("Open with...")} onPointerDown={event => event.stopPropagation()} onSubmit={event => {
      event.preventDefault();
      if (remember) {
        const current = getFileOpening();
        if (Object.keys(current.extensions).length >= 128 && !Object.hasOwn(current.extensions, extension)) { setError("Remove an older file-type rule before adding another."); return; }
        if (!saveFileOpening({ ...current, extensions: { ...current.extensions, [extension]: opener } })) {
          setError("The default could not be saved. You can still open the file without remembering this choice."); setRemember(false); return;
        }
      }
      onOpen(opener);
    }}>
      <header><span className="file-dialog-icon"><Icon name="document" /></span><div><strong>{t("Open with...")}</strong><small data-i18n-content="name">{path.split("/").at(-1)}</small></div></header>
      <label><span>{t("Application")}</span><select aria-label={t("Application")} value={opener} onChange={event => setOpener(event.target.value as ConcreteFileOpener)}>
        {(["builtin", "vscode", "linux"] as const).filter(value => allowCode || value !== "vscode").map(value => <option key={value} value={value}>{t(FILE_OPENER_LABELS[value])}</option>)}
      </select></label>
      <p>{t(opener === "builtin" ? "Text files use Vim mode; images and media use the built-in preview." : opener === "vscode" ? "Open Linux VS Code inside Solara. Missing applications or display components require confirmation." : "Use the application's existing Linux file association. WSLg may be required.")}</p>
      <label className="file-remember-choice"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} /><span>{extension === NO_EXTENSION ? t("Remember for files without an extension") : t("Remember for {0} files", { 0: extension })}</span></label>
      <small>{t("This changes Solara only, not Windows or Linux system file associations.")}</small>
      {error && <p role="alert">{t(error)}</p>}
      <footer><button type="button" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="primary">{t("Open")}</button></footer>
    </form>
  </div>;
}
