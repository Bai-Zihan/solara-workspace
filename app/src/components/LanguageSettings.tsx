import { useState } from "react";
import { t, useLanguage } from "../lib/i18n";
import type { Language } from "../lib/i18n";
import { SystemMessage } from "./SystemMessage";
import "./language.css";

export function LanguageSettings() {
  const [language, setLanguage] = useLanguage();
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState(""), [error, setError] = useState("");
  return <section className="language-settings">
    <header><h2>{t("Language and region")}</h2><p>{t("Choose the language used by Solara.")}</p></header>
    <label><strong>{t("Interface language")}</strong><select aria-label={t("Interface language")} value={language} disabled={busy} onChange={async event => {
      const value = event.target.value as Language;
      setBusy(true); setError(""); setNotice("");
      try { const result = await setLanguage(value); setNotice(result.persistent ? "Language saved" : "Language changed for this session only; preferences could not be saved."); }
      catch { setError("Could not save the language preference."); }
      finally { setBusy(false); }
    }}><option value="zh-CN">{t("Simplified Chinese")}</option><option value="en">{t("English")}</option></select></label>
    <p>{t("Changes apply immediately to all open windows and are remembered on this device.")}</p>
    <p>{t("Your input, AI replies, names, paths, code and original command output are not translated.")}</p>
    <small>{t("Windows file pickers follow the Windows display language.")}</small>
    {notice && <p role="status"><SystemMessage text={notice} kind="status" /></p>}
    {error && <p role="alert"><SystemMessage text={error} /></p>}
  </section>;
}
