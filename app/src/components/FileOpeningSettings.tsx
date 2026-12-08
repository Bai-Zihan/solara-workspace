import { useState } from "react";
import { FILE_OPENERS, NO_EXTENSION, normalizeFileExtension, type FileOpener, type FileOpeningPreferences } from "../../shared/file-opening.mjs";
import { FILE_OPENER_LABELS, getFileOpening, saveFileOpening, useFileOpening } from "../lib/file-opening";
import { t } from "../lib/i18n";

export function FileOpeningSettings() {
  const preferences = useFileOpening();
  const [extension, setExtension] = useState(""), [opener, setOpener] = useState<FileOpener>("builtin"), [notice, setNotice] = useState("");
  const options = FILE_OPENERS.map(value => <option key={value} value={value}>{t(FILE_OPENER_LABELS[value])}</option>);
  const update = (next: FileOpeningPreferences) => setNotice(saveFileOpening(next) ? "Default applications saved" : "Defaults changed for this session only; preferences could not be saved.");
  return <section className="file-opening-settings">
    <header><h2>{t("Default applications")}</h2><p>{t("Choose how Solara opens files. Folders always open in the file manager.")}</p></header>
    <label><strong>{t("Text and code files")}</strong><select aria-label={t("Text and code files")} value={preferences.text} onChange={event => update({ ...getFileOpening(), text: event.target.value as FileOpener })}>{options}</select></label>
    <p>{t("Other formats keep their built-in previews unless you add a file-type rule below. Right-click a file and choose Open with for a one-time choice.")}</p>
    <h3>{t("File-type overrides")}</h3>
    <form className="file-association-add" onSubmit={event => {
      event.preventDefault(); const key = normalizeFileExtension(extension);
      if (!key) return;
      const current = getFileOpening();
      update({ ...current, extensions: { ...current.extensions, [key]: opener } }); setExtension("");
    }}>
      <input aria-label={t("File extension")} value={extension} placeholder={t("e.g. .txt")} maxLength={33} spellCheck={false} onChange={event => setExtension(event.target.value)} />
      <select aria-label={t("Default for this file type")} value={opener} onChange={event => setOpener(event.target.value as FileOpener)}>{options}</select>
      <button type="submit" disabled={!normalizeFileExtension(extension) || Object.keys(preferences.extensions).length >= 128 && !Object.hasOwn(preferences.extensions, normalizeFileExtension(extension)!)}>{t("Add or update")}</button>
    </form>
    <div className="file-association-list">
      {Object.entries(preferences.extensions).sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) => <div className="file-association-row" key={key}>
        <strong>{key === NO_EXTENSION ? t("Files without an extension") : key}</strong>
        <select aria-label={key === NO_EXTENSION ? t("Files without an extension") : t("Default for {0}", { 0: key })} value={value} onChange={event => {
          const current = getFileOpening(); update({ ...current, extensions: { ...current.extensions, [key]: event.target.value as FileOpener } });
        }}>{options}</select>
        <button aria-label={t("Remove rule for {0}", { 0: key === NO_EXTENSION ? t("Files without an extension") : key })} onClick={() => {
          const current = getFileOpening(); const extensions = { ...current.extensions }; delete extensions[key]; update({ ...current, extensions });
        }}>{t("Remove")}</button>
      </div>)}
      {!Object.keys(preferences.extensions).length && <p>{t("No file-type overrides. Use the default above or choose an application when opening a file.")}</p>}
    </div>
    <p>{t("This changes Solara only, not Windows or Linux system file associations.")}</p>
    <p>{t("Choosing VS Code does not silently install it. Installation is confirmed separately when needed.")}</p>
    {notice && <p role="status">{t(notice)}</p>}
  </section>;
}
