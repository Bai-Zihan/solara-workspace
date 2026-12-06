export const RECENT_KEY = "solara.files.recent.v1";
export const DESKTOP_KEY = "solara.desktop.v2";
export const LAYOUTS_KEY = "solara.workspaces.v1";
export const MAX_RECENT = 120;
export const MAX_WINDOWS = 32;
export const MAX_LAYOUTS = 12;
export const MAX_DRAFT_BYTES = 1024 * 1024;
export const MAX_DRAFT_TOTAL = 16 * MAX_DRAFT_BYTES;
export const MAX_DRAFTS = 32;

const surfaces = new Set(["files", "viewer", "software", "containers", "system", "maintenance", "activity", "operations", "assistant"]);
const tabs = new Set(["terminal", "guide", "tasks"]);
const views = new Set(["files", "recent", "starred"]);
const text = (value, max) => typeof value === "string" && value.length > 0 && value.length <= max && !value.includes("\0");
const number = (value, fallback = 0) => Number.isFinite(value) && value >= 0 ? value : fallback;
const stamp = value => Number.isFinite(value) && value > 0 && value < 8640000000000000 ? value : 0;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const validDistro = value => text(value, 128);
export const validPath = (value, virtual = false) => text(value, 4096) && (virtual && ["~", "trash:"].includes(value) || value.startsWith("/") && !value.split("/").some(part => part === "." || part === ".."));

export function normalizeRecent(value) {
  if (!value || !validDistro(value.distro) || !validPath(value.path) || !stamp(value.openedAt)) return null;
  return { distro: value.distro, path: value.path, name: value.path.split("/").at(-1) || "/", type: "file", kind: "file", isDirectory: false,
    sizeBytes: number(value.sizeBytes), modifiedAt: stamp(value.modifiedAt), openedAt: value.openedAt,
    hidden: (value.path.split("/").at(-1) || "").startsWith("."), ...(text(value.identity, 512) ? { identity: value.identity } : {}) };
}

export function normalizeRecents(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.slice(0, MAX_RECENT * 4).map(normalizeRecent).filter(Boolean).sort((a, b) => b.openedAt - a.openedAt).filter(item => {
    const key = JSON.stringify([item.distro, item.path]);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, MAX_RECENT);
}

export function rememberRecent(records, value) {
  const next = normalizeRecent(value);
  return normalizeRecents(next ? [next, ...records.filter(item => item.distro !== next.distro || item.path !== next.path)] : records);
}

export function normalizeWindows(value, viewport = {}) {
  if (!Array.isArray(value)) return [];
  const width = Math.max(280, number(viewport.width, 1600) - 24), height = Math.max(200, number(viewport.height, 900) - 70);
  const seen = new Set();
  return value.slice(0, MAX_WINDOWS).filter(item => item && text(item.id, 128) && /^[a-z0-9-]+$/i.test(item.id)
    && (item.kind === "terminal" || item.kind === "feature" && surfaces.has(item.surface))
    && !(item.surface === "viewer" && !validPath(item.path))).filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id); return true;
  }).sort((a, b) => number(a.layer) - number(b.layer)).map((item, index) => {
    const w = clamp(number(item.width, 900), 280, width), h = clamp(number(item.height, 600), 200, height);
    const result = { id: item.id, kind: item.kind, title: text(item.title, 160) ? item.title : item.kind === "terminal" ? "Terminal" : "Files",
      x: clamp(number(item.x, 120), 12, Math.max(12, width + 12 - w)), y: clamp(number(item.y, 70), 44, Math.max(44, height + 44 - h)),
      width: w, height: h, layer: index + 10, minimized: item.minimized === true, maximized: item.maximized === true };
    if (validDistro(item.distro || viewport.distro)) result.distro = item.distro || viewport.distro;
    if (item.kind === "terminal") {
      result.tab = tabs.has(item.tab) ? item.tab : "terminal";
      if (text(item.terminalSessionId, 128) && /^[a-z0-9-]+$/i.test(item.terminalSessionId)) result.terminalSessionId = item.terminalSessionId;
      if (validPath(item.terminalCwd)) result.terminalCwd = item.terminalCwd;
    } else {
      result.surface = item.surface;
      if (item.surface === "files" || item.surface === "viewer") result.path = validPath(item.path, item.surface === "files") ? item.path : "~";
      if (item.surface === "files") result.fileView = views.has(item.fileView) ? item.fileView : "files";
    }
    return result;
  });
}

export function desktopSnapshot(windows, viewport) { return { version: 2, windows: normalizeWindows(windows, viewport) }; }
export function readDesktopSnapshot(value, viewport) {
  return value?.version === 2 && Array.isArray(value.windows) ? desktopSnapshot(value.windows, viewport) : null;
}

export function normalizeLayouts(value, viewport) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.slice(0, MAX_LAYOUTS * 2).filter(item => item && text(item.id, 128) && /^[a-z0-9-]+$/i.test(item.id)
    && text(item.name, 64) && validDistro(item.distro) && stamp(item.createdAt) && Array.isArray(item.windows)).filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id); return true;
  }).map(item => ({ id: item.id, name: item.name, distro: item.distro, createdAt: item.createdAt,
    windows: normalizeWindows(item.windows, { ...viewport, distro: item.distro }) })).slice(0, MAX_LAYOUTS);
}

export function mergeWorkspaceWindows(current, desired, viewport = {}, mintId = () => crypto.randomUUID()) {
  const matched = new Set(), result = [...current];
  let layer = Math.max(10, ...current.map(item => number(item.layer))) + 1;
  const same = (a, b) => (a.distro || viewport.distro) === (b.distro || viewport.distro) && a.kind === b.kind
    && (a.kind === "terminal" ? a.terminalSessionId && a.terminalSessionId === b.terminalSessionId || a.id === b.id
      : a.surface === b.surface && (a.path || "") === (b.path || "") && (a.fileView || "files") === (b.fileView || "files"));
  for (const saved of normalizeWindows(desired, viewport)) {
    const index = result.findIndex((item, i) => !matched.has(i) && same(item, saved));
    if (index >= 0) {
      const live = result[index];
      result[index] = { ...live, x: saved.x, y: saved.y, width: saved.width, height: saved.height,
        maximized: saved.maximized, minimized: live.dirty ? live.minimized : saved.minimized, layer: layer++ };
      matched.add(index);
    } else if (result.length < MAX_WINDOWS) {
      result.push({ ...saved, id: `${saved.kind === "terminal" ? "terminal" : saved.surface}-${mintId()}`, layer: layer++ });
      matched.add(result.length - 1);
    }
  }
  return result;
}

export function draftKey(distro, path) {
  if (!validDistro(distro) || !validPath(path)) throw new Error("Invalid draft location");
  return JSON.stringify([distro, path]);
}

export function normalizeDraft(value) {
  if (!value || value.version !== 1 || !validDistro(value.distro) || !validPath(value.path) || !text(value.baseVersion, 512)
    || typeof value.text !== "string" || value.text.includes("\0") || new TextEncoder().encode(value.text).byteLength > MAX_DRAFT_BYTES || !stamp(value.updatedAt)) return null;
  return { version: 1, distro: value.distro, path: value.path, baseVersion: value.baseVersion, text: value.text, updatedAt: value.updatedAt,
    anchor: clamp(number(value.anchor), 0, value.text.length), head: clamp(number(value.head), 0, value.text.length), scrollTop: clamp(number(value.scrollTop), 0, 1e8) };
}
