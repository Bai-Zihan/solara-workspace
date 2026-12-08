const encoder = new TextEncoder();

export const FILE_CREATION_TYPES = Object.freeze([
  { id: "text", label: "Plain text file", extension: ".txt", content: "" },
  { id: "markdown", label: "Markdown file", extension: ".md", content: "" },
  { id: "python", label: "Python file", extension: ".py", content: "" },
  { id: "javascript", label: "JavaScript file", extension: ".js", content: "" },
  { id: "typescript", label: "TypeScript file", extension: ".ts", content: "" },
  { id: "json", label: "JSON file", extension: ".json", content: "{}\n" },
  { id: "shell", label: "Shell script", extension: ".sh", content: "" },
  { id: "html", label: "HTML file", extension: ".html", content: "" },
  { id: "css", label: "CSS file", extension: ".css", content: "" },
  { id: "custom", label: "Custom file type", extension: "", content: "" }
].map(type => Object.freeze(type)));

export function fileCreationType(id) {
  return FILE_CREATION_TYPES.find(type => type.id === id) || FILE_CREATION_TYPES.at(-1);
}

export function fileCreationName(name, typeId) {
  const { extension } = fileCreationType(typeId);
  if (!name || !extension || name.toLowerCase().endsWith(extension)) return name;
  return name + extension;
}

export function fileCreationTypeFromName(name) {
  return FILE_CREATION_TYPES.find(type => type.extension && name.toLowerCase().endsWith(type.extension))?.id || null;
}

export function changeFileCreationType(name, previousId, nextId) {
  if (!name) return name;
  const previous = fileCreationType(previousId), next = fileCreationType(nextId);
  const fullName = fileCreationName(name, previousId);
  if (!next.extension) return fullName;
  const previousExtension = previous.extension || fileCreationType(fileCreationTypeFromName(fullName)).extension;
  const stem = previousExtension && fullName.toLowerCase().endsWith(previousExtension) ? fullName.slice(0, -previousExtension.length) : fullName;
  return fileCreationName(stem, nextId);
}

export function fileCreationError(name, existingNames = []) {
  if (typeof name !== "string" || !name.trim()) return "Enter a file name";
  if (name === "." || name === ".." || /[\/\x00-\x1f\x7f]/.test(name)) return "Use a single file name without slashes or control characters";
  if (encoder.encode(name).length > 255) return "File names must be at most 255 UTF-8 bytes";
  if (existingNames.includes(name)) return "An item with this name already exists. Choose another name.";
  return null;
}
