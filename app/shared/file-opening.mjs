export const FILE_OPENING_KEY = "solara.files.opening.v1";
export const FILE_OPENERS = ["builtin", "vscode", "linux", "ask"];
export const NO_EXTENSION = "<none>";

export function normalizeFileExtension(value) {
  if (value === NO_EXTENSION) return value;
  if (typeof value !== "string") return null;
  const extension = value.trim().toLowerCase().replace(/^\./, "");
  return /^[a-z0-9][a-z0-9_+-]{0,31}$/.test(extension) ? "." + extension : null;
}

export function fileExtension(path) {
  const name = String(path).split("/").at(-1) || "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? normalizeFileExtension(name.slice(dot)) || NO_EXTENSION : NO_EXTENSION;
}

export function normalizeFileOpening(value) {
  const result = { version: 1, text: "builtin", extensions: {} };
  if (!value || value.version !== 1) return result;
  if (FILE_OPENERS.includes(value.text)) result.text = value.text;
  if (value.extensions && typeof value.extensions === "object" && !Array.isArray(value.extensions)) {
    for (const [raw, opener] of Object.entries(value.extensions).slice(0, 128)) {
      const extension = normalizeFileExtension(raw);
      if (extension && FILE_OPENERS.includes(opener)) result.extensions[extension] = opener;
    }
  }
  return result;
}

export function fileOpener(preferences, path, kind) {
  const extension = fileExtension(path);
  if (Object.hasOwn(preferences.extensions, extension)) return preferences.extensions[extension];
  return kind === "text" || kind === "large-text" ? preferences.text : "builtin";
}
