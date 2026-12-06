import type { DesktopWindow, DirectoryEntry } from "../src/types";
export interface RecentFile extends DirectoryEntry { distro: string; openedAt: number }
export interface SavedWorkspace { id: string; name: string; distro: string; createdAt: number; windows: DesktopWindow[] }
export interface EditorDraft { version: 1; distro: string; path: string; baseVersion: string; text: string; updatedAt: number; anchor: number; head: number; scrollTop: number }
export const RECENT_KEY: string;
export const DESKTOP_KEY: string;
export const LAYOUTS_KEY: string;
export const MAX_RECENT: number;
export const MAX_WINDOWS: number;
export const MAX_LAYOUTS: number;
export const MAX_DRAFT_BYTES: number;
export const MAX_DRAFT_TOTAL: number;
export const MAX_DRAFTS: number;
export function validDistro(value: unknown): value is string;
export function validPath(value: unknown, virtual?: boolean): value is string;
export function normalizeRecent(value: unknown): RecentFile | null;
export function normalizeRecents(value: unknown): RecentFile[];
export function rememberRecent(records: RecentFile[], value: unknown): RecentFile[];
export interface Viewport { width?: number; height?: number; distro?: string | null }
export function normalizeWindows(value: unknown, viewport?: Viewport): DesktopWindow[];
export function desktopSnapshot(windows: DesktopWindow[], viewport?: Viewport): { version: 2; windows: DesktopWindow[] };
export function readDesktopSnapshot(value: unknown, viewport?: Viewport): { version: 2; windows: DesktopWindow[] } | null;
export function normalizeLayouts(value: unknown, viewport?: Viewport): SavedWorkspace[];
export function mergeWorkspaceWindows(current: DesktopWindow[], desired: DesktopWindow[], viewport?: Viewport, mintId?: () => string): DesktopWindow[];
export function draftKey(distro: string, path: string): string;
export function normalizeDraft(value: unknown): EditorDraft | null;
