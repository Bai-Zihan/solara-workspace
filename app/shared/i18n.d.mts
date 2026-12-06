export type Language = "zh-CN" | "en";
export const languages: readonly Language[];
export const messages: [string, string, { localize?: number[]; aliases?: string[] }?][];
export function isLanguage(value: unknown): value is Language;
export function translate(language: Language, source: string, values?: Record<string, unknown>): string;
export function translateKnown(language: Language, source: string, values?: Record<string, unknown>): string | null;
export function canonicalMessage(source: string): string | null;
export function hasMessage(source: string): boolean;
