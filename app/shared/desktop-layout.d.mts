export interface ShortcutSlot { column: number; row: number }
export type ShortcutSlots = Record<string, ShortcutSlot>;
export const SHORTCUT_LAYOUT_KEY: string;
export function normalizeShortcutSlots(value: unknown, ids: string[]): ShortcutSlots;
export function placeShortcuts(ids: string[], saved: ShortcutSlots, rows: number, columns: number): ShortcutSlots;
export function moveShortcut(slots: ShortcutSlots, id: string, target: ShortcutSlot): ShortcutSlots;
