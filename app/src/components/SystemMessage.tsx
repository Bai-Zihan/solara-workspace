import { useState } from "react";
import { knownMessage, t } from "../lib/i18n";

export function SystemMessage({ text, kind = "error" }: { text: string; kind?: "error" | "status" }) {
  const [expanded, setExpanded] = useState(false);
  const translated = knownMessage(text);
  if (translated !== null) return <>{translated}</>;
  return <span className="system-message">
    <span>{t(kind === "error" ? "Operation could not be completed. View the original output for details." : "The operation returned a result. View the original output for details.")}</span>
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{t(expanded ? "Hide original output" : "Original output")}</button>
    {expanded && <code data-i18n-content="raw">{text}</code>}
  </span>;
}
