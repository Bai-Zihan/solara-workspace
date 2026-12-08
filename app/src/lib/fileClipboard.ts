import { useSyncExternalStore } from "react";
import type { DirectoryEntry, FileSelection } from "../types";

export interface FileClipboard {
  distro: string;
  mode: "copy" | "move";
  items: FileSelection[];
}

let snapshot: FileClipboard | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function setFileClipboard(value: FileClipboard | null) {
  snapshot = value;
  for (const listener of listeners) listener();
}

export function useFileClipboard() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

export function getFileClipboard() { return snapshot; }

export function selectFiles(entries: DirectoryEntry[]): FileSelection[] {
  return entries.map(({ path, identity }) => ({ path, identity }));
}

export const FILE_DRAG_TYPE = "application/x-solara-files";
export const FILES_CHANGED = "solara:files-changed";
export function filesChanged(distro?: string | null) {
  window.dispatchEvent(new CustomEvent(FILES_CHANGED, { detail: distro }));
}
