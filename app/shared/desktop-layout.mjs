export const SHORTCUT_LAYOUT_KEY = "solara.desktop.shortcuts.v1";

export function normalizeShortcutSlots(value, ids) {
  const result = {};
  if (!value || value.version !== 1 || !value.slots || typeof value.slots !== "object" || Array.isArray(value.slots)) return result;
  for (const id of ids) {
    const slot = Object.hasOwn(value.slots, id) ? value.slots[id] : null;
    if (slot && Number.isInteger(slot.column) && Number.isInteger(slot.row)
      && slot.column >= 0 && slot.column < 64 && slot.row >= 0 && slot.row < 64) {
      result[id] = { column: slot.column, row: slot.row };
    }
  }
  return result;
}

export function placeShortcuts(ids, saved, rows, columns) {
  rows = Math.max(1, Math.min(64, Math.floor(rows) || 1));
  columns = Math.max(1, Math.min(64, Math.floor(columns) || 1));
  const result = {}, occupied = new Set();
  const key = slot => slot.column * rows + slot.row;
  for (const id of ids) {
    const slot = saved[id];
    if (slot && Number.isInteger(slot.column) && Number.isInteger(slot.row) && slot.column >= 0 && slot.row >= 0
      && slot.column < columns && slot.row < rows && !occupied.has(key(slot))) {
      result[id] = { ...slot }; occupied.add(key(slot));
    }
  }
  let cursor = 0;
  for (const id of ids) {
    if (result[id]) continue;
    while (occupied.has(cursor)) cursor++;
    if (cursor >= rows * columns) break;
    result[id] = { column: Math.floor(cursor / rows), row: cursor % rows };
    occupied.add(cursor++);
  }
  return result;
}

export function moveShortcut(slots, id, target) {
  const origin = slots[id];
  if (!origin || !Number.isInteger(target?.column) || !Number.isInteger(target?.row)
    || target.column < 0 || target.column >= 64 || target.row < 0 || target.row >= 64) return slots;
  const other = Object.keys(slots).find(key => key !== id && slots[key].column === target.column && slots[key].row === target.row);
  return { ...slots, [id]: { ...target }, ...(other ? { [other]: { ...origin } } : {}) };
}
