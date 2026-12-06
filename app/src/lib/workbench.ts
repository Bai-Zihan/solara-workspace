import { useSyncExternalStore } from "react";
import { DESKTOP_KEY, LAYOUTS_KEY, MAX_LAYOUTS, RECENT_KEY, desktopSnapshot, normalizeLayouts, normalizeRecents, readDesktopSnapshot, rememberRecent } from "../../shared/work-state.mjs";
import type { RecentFile, SavedWorkspace } from "../../shared/work-state.mjs";
import type { DesktopWindow, FilePreviewPayload } from "../types";

function read(key: string) {
  try { const value = localStorage.getItem(key); return value && value.length < 512 * 1024 ? JSON.parse(value) : null; } catch { return null; }
}
let recents = normalizeRecents(read(RECENT_KEY));
let layouts = normalizeLayouts(read(LAYOUTS_KEY));
let fontSize = read("solara.editor.font-size.v1");
if (!Number.isInteger(fontSize) || fontSize < 10 || fontSize > 28) fontSize = 13;
const recentListeners = new Set<() => void>(), layoutListeners = new Set<() => void>(), fontListeners = new Set<() => void>();
const subscribe = (listeners: Set<() => void>) => (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const recentSubscribe = subscribe(recentListeners), layoutSubscribe = subscribe(layoutListeners), fontSubscribe = subscribe(fontListeners);
const emit = (listeners: Set<() => void>) => { for (const listener of listeners) listener(); };
const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

export const useRecentFiles = () => useSyncExternalStore(recentSubscribe, () => recents, () => recents);
export const useSavedWorkspaces = () => useSyncExternalStore(layoutSubscribe, () => layouts, () => layouts);
export const useEditorFontSize = () => useSyncExternalStore(fontSubscribe, () => fontSize as number, () => 13);

export function recordRecentFile(distro: string, file: FilePreviewPayload) {
  const next = rememberRecent(recents, { distro, path: file.path, sizeBytes: file.sizeBytes, identity: file.version, modifiedAt: file.modifiedAt || 0, openedAt: Date.now() });
  let persistent = true;
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { persistent = false; }
  recents = next; emit(recentListeners); return persistent;
}

export function touchRecentFile(distro: string, path: string) {
  const existing = recents.find(item => item.distro === distro && item.path === path);
  if (!existing) return;
  const next = rememberRecent(recents, { ...existing, openedAt: Date.now() });
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { return; }
  recents = next; emit(recentListeners);
}

export function removeRecentFiles(distro: string, paths?: string[]) {
  const selected = paths ? new Set(paths) : null;
  const next = recents.filter(item => item.distro !== distro || selected && !selected.has(item.path));
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  recents = next; emit(recentListeners);
}

export function readDesktopWindows() {
  return readDesktopSnapshot(read(DESKTOP_KEY), viewport())?.windows ?? null;
}
export function saveDesktopWindows(windows: DesktopWindow[], distro?: string | null) {
  localStorage.setItem(DESKTOP_KEY, JSON.stringify(desktopSnapshot(windows, { ...viewport(), distro })));
}

export function saveWorkspace(name: string, windows: DesktopWindow[], distro: string) {
  const cleaned = name.trim();
  if (!cleaned || cleaned.length > 64) throw new Error("Enter a workspace name of 1 to 64 characters");
  if (layouts.length >= MAX_LAYOUTS) throw new Error("Remove an older workspace before saving another");
  if (layouts.some(item => item.name === cleaned && item.distro === distro)) throw new Error("A workspace with this name already exists");
  const candidate = normalizeLayouts([{ id: `layout-${crypto.randomUUID()}`, name: cleaned, distro, createdAt: Date.now(), windows }, ...layouts], viewport());
  localStorage.setItem(LAYOUTS_KEY, JSON.stringify(candidate));
  layouts = candidate; emit(layoutListeners);
}
export function removeWorkspace(id: string) {
  const next = layouts.filter(item => item.id !== id);
  localStorage.setItem(LAYOUTS_KEY, JSON.stringify(next));
  layouts = next; emit(layoutListeners);
}

export function setEditorFontSize(value: number) {
  if (!Number.isInteger(value) || value < 10 || value > 28) return false;
  fontSize = value; emit(fontListeners);
  try { localStorage.setItem("solara.editor.font-size.v1", JSON.stringify(value)); return true; } catch { return false; }
}

window.addEventListener("storage", event => {
  if (event.key === RECENT_KEY || event.key === null) { recents = normalizeRecents(read(RECENT_KEY)); emit(recentListeners); }
  if (event.key === LAYOUTS_KEY || event.key === null) { layouts = normalizeLayouts(read(LAYOUTS_KEY)); emit(layoutListeners); }
  if (event.key === "solara.editor.font-size.v1" || event.key === null) {
    const next = read("solara.editor.font-size.v1"); fontSize = Number.isInteger(next) && next >= 10 && next <= 28 ? next : 13; emit(fontListeners);
  }
});
export type { RecentFile, SavedWorkspace };
