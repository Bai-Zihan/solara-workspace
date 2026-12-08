export type FileOpener = "builtin" | "vscode" | "linux" | "ask";
export interface FileOpeningPreferences { version: 1; text: FileOpener; extensions: Record<string, FileOpener> }
export const FILE_OPENING_KEY: string;
export const FILE_OPENERS: FileOpener[];
export const NO_EXTENSION: string;
export function normalizeFileExtension(value: unknown): string | null;
export function fileExtension(path: string): string;
export function normalizeFileOpening(value: unknown): FileOpeningPreferences;
export function fileOpener(preferences: FileOpeningPreferences, path: string, kind: string): FileOpener;
