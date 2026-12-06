import { useSyncExternalStore } from "react";
import { isLanguage, translate, translateKnown } from "../../shared/i18n.mjs";
import type { Language } from "../../shared/i18n.mjs";
export type { Language } from "../../shared/i18n.mjs";

export const LANGUAGE_KEY = "solara.language.v1";
const listeners = new Set<() => void>();
let language: Language = "zh-CN";
try { const saved = localStorage.getItem(LANGUAGE_KEY); if (isLanguage(saved)) language = saved; } catch { /* Session-only language still works. */ }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getLanguage = () => language;
export const getLocale = () => language === "en" ? "en-US" : "zh-CN";
export const t = (source: string, values?: Record<string, unknown>) => translate(language, source, values);
export const knownMessage = (source: string) => translateKnown(language, source);

function applyLanguage(next: Language) {
  const changed = next !== language;
  language = next;
  document.documentElement.lang = next;
  if (changed) for (const listener of listeners) listener();
}

export async function initializeLanguage() {
  try {
    const native = await window.solaraDesktop?.getLanguage?.();
    if (isLanguage(native)) language = native;
  } catch { /* A saved local preference is retained if native initialization fails. */ }
  applyLanguage(language);
  window.solaraDesktop?.onLanguageChanged?.(next => {
    if (!isLanguage(next)) return;
    try { localStorage.setItem(LANGUAGE_KEY, next); } catch { /* Native preferences remain authoritative. */ }
    applyLanguage(next);
  });
}

export async function setLanguage(next: Language) {
  if (!isLanguage(next)) throw new Error("Unsupported interface language");
  let persistent = false;
  if (window.solaraDesktop) { await window.solaraDesktop.setLanguage(next); persistent = true; }
  try { localStorage.setItem(LANGUAGE_KEY, next); persistent = true; } catch { /* Report session-only use below. */ }
  applyLanguage(next);
  return { persistent };
}

export const useLanguage = () => [useSyncExternalStore(subscribe, getLanguage, getLanguage), setLanguage] as const;

export function windowTitle(title: string, kind: string, surface?: string) {
  if (surface === "viewer") return title;
  if (kind === "terminal" && !/^Terminal(?: \d+)?$/.test(title)) return title;
  return t(title);
}
