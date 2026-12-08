import common from "./locales/common.mjs";
import files from "./locales/files.mjs";
import assistant from "./locales/assistant.mjs";
import operations from "./locales/operations.mjs";
import runtime from "./locales/runtime.mjs";
import desktop from "./locales/desktop.mjs";
import software from "./locales/software.mjs";
import wallpaper from "./locales/wallpaper.mjs";
import backend from "./locales/backend.mjs";
import editor from "./locales/editor.mjs";
import workbench from "./locales/workbench.mjs";
import computer from "./locales/computer.mjs";
import apps from "./locales/apps.mjs";
import desktopFiles from "./locales/desktop-files.mjs";

export const languages = Object.freeze(["zh-CN", "en"]);
export const messages = [...common, ...files, ...assistant, ...operations, ...runtime, ...desktop, ...software, ...wallpaper, ...backend, ...editor, ...workbench, ...computer, ...apps, ...desktopFiles];
export const isLanguage = value => languages.includes(value);
const aliases = new Map();
for (const entry of messages) for (const text of [entry[0], entry[1], ...(entry[2]?.aliases || [])]) if (!aliases.has(text)) aliases.set(text, entry);
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patterns = [];
for (const entry of messages) for (const text of [entry[0], entry[1]]) {
  const tokens = [...text.matchAll(/\{(\d+)\}/g)];
  const literal = text.replace(/\{\d+\}/g, "");
  if (!tokens.length || !/[\p{L}]{2}/u.test(literal)) continue;
  let cursor = 0, pattern = "^";
  for (const token of tokens) { pattern += escape(text.slice(cursor, token.index)) + "([\\s\\S]*?)"; cursor = token.index + token[0].length; }
  patterns.push({ entry, tokens, pattern: new RegExp(pattern + escape(text.slice(cursor)) + "$"), specificity: literal.length });
}
patterns.sort((left, right) => right.specificity - left.specificity);

function format(language, entry, values = {}) {
  return entry[language === "en" ? 0 : 1].replace(/\{(\d+)\}/g, (token, key) => {
    if (!Object.hasOwn(values, key)) return token;
    const value = String(values[key] ?? "");
    const nested = entry[2]?.localize?.includes(Number(key)) && aliases.get(value);
    return nested ? nested[language === "en" ? 0 : 1] : value;
  });
}

// Only application-owned messages use template matching. Never pass user content here.
export function translateKnown(language, source, values) {
  if (typeof source !== "string") return null;
  const entry = aliases.get(source);
  if (entry) return format(language, entry, values);
  if (values) return null;
  for (const candidate of patterns) {
    const match = candidate.pattern.exec(source);
    if (match) return format(language, candidate.entry, Object.fromEntries(candidate.tokens.map((token, index) => [token[1], match[index + 1]])));
  }
  return null;
}

export function translate(language, source, values) {
  return translateKnown(language, source, values) ?? String(source ?? "");
}

export function canonicalMessage(source) { return aliases.get(source)?.[0] ?? null; }
export function hasMessage(source) { return aliases.has(source); }
