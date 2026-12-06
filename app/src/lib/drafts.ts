import { draftKey, MAX_DRAFT_BYTES, MAX_DRAFT_TOTAL, MAX_DRAFTS, normalizeDraft } from "../../shared/work-state.mjs";
import type { EditorDraft } from "../../shared/work-state.mjs";

type Change = { distro: string; path: string; draft: EditorDraft | null };
export interface DraftStatus { saving: boolean; savedAt: number; error: string }
const pending = new Map<string, Change>();
const statuses = new Map<string, DraftStatus>();
const listeners = new Map<string, Set<(value: DraftStatus) => void>>();
const timers = new Map<string, number>();
const queues = new Map<string, Promise<void>>();
const EMERGENCY_KEY = "solara.editor.pending-drafts.v1";
let database: Promise<IDBDatabase> | undefined;

function nativeStorage() { return window.solaraDesktop?.getDraft && window.solaraDesktop?.putDraft && window.solaraDesktop?.removeDraft && window.solaraDesktop?.flushDrafts ? window.solaraDesktop : null; }
function publish(key: string, value: DraftStatus) {
  statuses.set(key, value);
  for (const listener of listeners.get(key) || []) listener(value);
}
function unavailable(error: unknown) {
  return error instanceof Error && error.message.includes("storage is full") ? "Recovery draft storage is full. Save or discard older drafts." : "Could not save the recovery draft. Keep this window open and save to Linux.";
}
function openDatabase() {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try { request = indexedDB.open("solara-editor-recovery", 1); } catch (error) { reject(error); return; }
    request.onupgradeneeded = () => request.result.createObjectStore("drafts");
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); database = undefined; }; resolve(request.result); };
    request.onerror = () => { database = undefined; reject(request.error); };
    request.onblocked = () => { database = undefined; reject(new Error("Recovery draft storage is unavailable")); };
  });
  return database;
}
async function store<T>(mode: IDBTransactionMode, operation: (value: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction("drafts", mode), request = operation(transaction.objectStore("drafts"));
    let result: T;
    request.onsuccess = () => { result = request.result; };
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error("Recovery draft storage is unavailable"));
  });
}
async function browserWrite(change: Change) {
  const key = draftKey(change.distro, change.path);
  if (change.draft === null) { await store("readwrite", value => value.delete(key)); return; }
  const record = normalizeDraft(change.draft);
  if (!record || draftKey(record.distro, record.path) !== key) throw new Error("Invalid recovery draft");
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("drafts", "readwrite"), value = transaction.objectStore("drafts"), all = value.getAll();
    all.onsuccess = () => {
      const others = all.result.map(normalizeDraft).filter((item): item is EditorDraft => Boolean(item) && draftKey(item!.distro, item!.path) !== key);
      const size = others.reduce((sum, item) => sum + new TextEncoder().encode(item.text).byteLength, 0) + new TextEncoder().encode(record.text).byteLength;
      if (others.length >= MAX_DRAFTS || size > MAX_DRAFT_TOTAL) { transaction.abort(); return; }
      value.put(record, key);
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error("Recovery draft storage is full. Save or discard older drafts."));
  });
}

function readEmergency(): Change[] {
  try {
    const raw = localStorage.getItem(EMERGENCY_KEY);
    if (!raw || raw.length > 2 * MAX_DRAFT_BYTES) return [];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.slice(0, MAX_DRAFTS).flatMap(item => {
      try { const key = draftKey(item?.distro, item?.path), draft = normalizeDraft(item?.draft); return item.draft === null || draft && draftKey(draft.distro, draft.path) === key ? [{ distro: item.distro, path: item.path, draft }] : []; } catch { return []; }
    });
  } catch { return []; }
}
function removeEmergency(key: string) {
  try { const records = readEmergency().filter(item => draftKey(item.distro, item.path) !== key); if (records.length) localStorage.setItem(EMERGENCY_KEY, JSON.stringify(records)); else localStorage.removeItem(EMERGENCY_KEY); } catch { /* A pending journal is retried on the next load. */ }
}

export async function loadDraft(distro: string, path: string) {
  const key = draftKey(distro, path), waiting = pending.get(key);
  if (waiting) return waiting.draft;
  const native = nativeStorage();
  if (native) {
    const record = normalizeDraft(await native.getDraft!({ distro, path }));
    return record && draftKey(record.distro, record.path) === key ? record : null;
  }
  let record = normalizeDraft(await store("readonly", value => value.get(key)));
  if (record && draftKey(record.distro, record.path) !== key) record = null;
  const emergency = readEmergency().find(item => draftKey(item.distro, item.path) === key);
  if (emergency) {
    if (emergency.draft === null || !record || emergency.draft.updatedAt >= record.updatedAt) { await browserWrite(emergency); record = emergency.draft; }
    removeEmergency(key);
  }
  return record;
}

export function subscribeDraft(distro: string, path: string, listener: (value: DraftStatus) => void) {
  const key = draftKey(distro, path), set = listeners.get(key) || new Set(); listeners.set(key, set); set.add(listener);
  listener(statuses.get(key) || { saving: false, savedAt: 0, error: "" });
  return () => { set.delete(listener); if (!set.size) listeners.delete(key); };
}

export function stageDraft(record: EditorDraft) {
  const key = draftKey(record.distro, record.path), normalized = normalizeDraft(record);
  if (!normalized) {
    clearTimeout(timers.get(key)); timers.delete(key); pending.delete(key);
    publish(key, { saving: false, savedAt: statuses.get(key)?.savedAt || 0, error: "Could not save the recovery draft. Keep this window open and save to Linux." }); return;
  }
  pending.set(key, { distro: record.distro, path: record.path, draft: normalized });
  publish(key, { saving: true, savedAt: statuses.get(key)?.savedAt || 0, error: "" });
  clearTimeout(timers.get(key));
  timers.set(key, window.setTimeout(() => { void flushDraft(record.distro, record.path).catch(() => {}); }, 450));
}

async function flushKey(key: string) {
  clearTimeout(timers.get(key)); timers.delete(key);
  const change = pending.get(key);
  if (!change) { if (statuses.get(key)?.error) throw new Error(statuses.get(key)!.error); return; }
  try {
    const native = nativeStorage();
    if (native) {
      const result = native.flushDrafts!([change]);
      if (!result.ok) throw new Error(result.error);
    } else await browserWrite(change);
    if (pending.get(key) === change) { pending.delete(key); removeEmergency(key); publish(key, { saving: false, savedAt: change.draft?.updatedAt || 0, error: "" }); }
  } catch (error) {
    publish(key, { saving: false, savedAt: statuses.get(key)?.savedAt || 0, error: unavailable(error) });
    throw error;
  }
}
export function flushDraft(distro: string, path: string) {
  const key = draftKey(distro, path);
  const next = (queues.get(key) || Promise.resolve()).catch(() => {}).then(() => flushKey(key));
  queues.set(key, next);
  void next.finally(() => { if (queues.get(key) === next) queues.delete(key); }).catch(() => {});
  return next;
}
export function discardDraft(distro: string, path: string) {
  const key = draftKey(distro, path);
  pending.set(key, { distro, path, draft: null });
  return flushDraft(distro, path);
}

function flushForUnload() {
  const changes = [...pending.values()];
  if (!changes.length) return;
  const native = nativeStorage();
  if (native) {
    const result = native.flushDrafts!(changes);
    for (const change of changes) {
      const key = draftKey(change.distro, change.path);
      if (result.ok && pending.get(key) === change) { pending.delete(key); publish(key, { saving: false, savedAt: change.draft?.updatedAt || 0, error: "" }); }
      else if (!result.ok) publish(key, { saving: false, savedAt: statuses.get(key)?.savedAt || 0, error: unavailable(new Error(result.error)) });
    }
  } else {
    try {
      const current = new Map(readEmergency().map(item => [draftKey(item.distro, item.path), item]));
      for (const item of changes) current.set(draftKey(item.distro, item.path), item);
      const json = JSON.stringify([...current.values()]);
      if (json.length <= 2 * MAX_DRAFT_BYTES) localStorage.setItem(EMERGENCY_KEY, json);
    } catch { /* The last committed IndexedDB drafts remain available. */ }
    for (const change of changes) void flushDraft(change.distro, change.path).catch(() => {});
  }
}
window.addEventListener("beforeunload", flushForUnload);
window.addEventListener("pagehide", flushForUnload);
document.addEventListener("visibilitychange", () => { if (document.hidden) flushForUnload(); });
