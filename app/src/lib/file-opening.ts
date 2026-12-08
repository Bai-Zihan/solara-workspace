import { useSyncExternalStore } from "react";
import { FILE_OPENING_KEY, normalizeFileOpening } from "../../shared/file-opening.mjs";
import type { FileOpener, FileOpeningPreferences } from "../../shared/file-opening.mjs";

export const FILE_OPENER_LABELS: Record<FileOpener, string> = {
  builtin: "Solara Vim editor and preview",
  vscode: "VS Code",
  linux: "Linux default application (external window)",
  ask: "Ask every time"
};

function read() {
  try { const raw = localStorage.getItem(FILE_OPENING_KEY); return normalizeFileOpening(raw && raw.length < 32 * 1024 ? JSON.parse(raw) : null); }
  catch { return normalizeFileOpening(null); }
}
let preferences = read();
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useFileOpening = () => useSyncExternalStore(subscribe, () => preferences, () => preferences);
export const getFileOpening = () => preferences;

export function saveFileOpening(next: FileOpeningPreferences) {
  preferences = normalizeFileOpening(next);
  let persistent = true;
  try { localStorage.setItem(FILE_OPENING_KEY, JSON.stringify(preferences)); } catch { persistent = false; }
  emit(); return persistent;
}

window.addEventListener("storage", event => {
  if (event.key === FILE_OPENING_KEY || event.key === null) { preferences = read(); emit(); }
});
