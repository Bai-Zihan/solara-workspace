export function fileCreationError(name: string, existingNames?: string[]): string | null;
export type FileCreationTypeId = "text" | "markdown" | "python" | "javascript" | "typescript" | "json" | "shell" | "html" | "css" | "custom";
export interface FileCreationType { readonly id: FileCreationTypeId; readonly label: string; readonly extension: string; readonly content: string }
export const FILE_CREATION_TYPES: readonly FileCreationType[];
export function fileCreationType(id: string): FileCreationType;
export function fileCreationName(name: string, typeId: string): string;
export function fileCreationTypeFromName(name: string): FileCreationTypeId | null;
export function changeFileCreationType(name: string, previousId: string, nextId: string): string;
