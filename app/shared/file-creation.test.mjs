import assert from "node:assert/strict";
import test from "node:test";
import { changeFileCreationType, FILE_CREATION_TYPES, fileCreationError, fileCreationName, fileCreationType, fileCreationTypeFromName } from "./file-creation.mjs";
import { hasMessage } from "./i18n.mjs";

test("new files accept Linux names, dotfiles and explicit extensions without renaming user input", () => {
  for (const name of ["notes.md", ".gitignore", "LICENSE", "my project.py", "中文文件.txt", "with\\backslash", " spaced.txt "])
    assert.equal(fileCreationError(name), null, name);
  assert.equal(fileCreationError("Case.txt", ["case.txt"]), null);
});

test("new file validation rejects traversal, control characters, empty input and exact collisions", () => {
  for (const name of ["", " ", ".", "..", "../escape", "folder/file.py", "bad\0name", "line\nbreak", "tab\tname", "bad\x7f"])
    assert.ok(fileCreationError(name), JSON.stringify(name));
  assert.equal(fileCreationError("existing.txt", ["existing.txt"]), "An item with this name already exists. Choose another name.");
  assert.equal(fileCreationError(".hidden", [".hidden"]), "An item with this name already exists. Choose another name.");
});

test("Linux file name limits count UTF-8 bytes rather than characters", () => {
  assert.equal(fileCreationError("a".repeat(255)), null);
  assert.ok(fileCreationError("a".repeat(256)));
  assert.equal(fileCreationError("文".repeat(85)), null);
  assert.ok(fileCreationError("文".repeat(86)));
});

test("file type choices are fixed, localized, immutable text formats rather than fake binary documents", () => {
  assert.equal(FILE_CREATION_TYPES.length, 10);
  assert.equal(new Set(FILE_CREATION_TYPES.map(type => type.id)).size, FILE_CREATION_TYPES.length);
  for (const type of FILE_CREATION_TYPES) {
    assert.ok(Object.isFrozen(type)); assert.ok(hasMessage(type.label), type.label);
    assert.equal(typeof type.content, "string");
    if (type.id !== "custom") assert.match(type.extension, /^\.[a-z]+$/);
    assert.ok(![".pdf", ".docx", ".png", ".zip"].includes(type.extension));
  }
  assert.deepEqual(JSON.parse(fileCreationType("json").content), {});
  assert.equal(fileCreationType("__proto__").id, "custom");
});

test("typed files automatically add one extension without changing complete names or custom dotfiles", () => {
  for (const type of FILE_CREATION_TYPES.filter(type => type.extension)) {
    assert.equal(fileCreationName("notes", type.id), "notes" + type.extension);
    assert.equal(fileCreationName("notes" + type.extension, type.id), "notes" + type.extension);
    assert.equal(fileCreationName("notes" + type.extension.toUpperCase(), type.id), "notes" + type.extension.toUpperCase());
    assert.equal(fileCreationName("", type.id), "");
  }
  for (const name of ["README", ".gitignore", "settings.env", "a.custom"]) assert.equal(fileCreationName(name, "custom"), name);
  assert.equal(fileCreationTypeFromName("hello.PY"), "python");
  assert.equal(fileCreationTypeFromName("hello.rb"), null);
});

test("changing the chosen file type replaces its own extension, preserves compound stems, and keeps custom names", () => {
  assert.equal(changeFileCreationType("notes", "text", "python"), "notes.py");
  assert.equal(changeFileCreationType("report.v2.md", "markdown", "json"), "report.v2.json");
  assert.equal(changeFileCreationType("notes.py", "python", "custom"), "notes.py");
  assert.equal(changeFileCreationType("notes.txt", "custom", "python"), "notes.py");
  assert.equal(changeFileCreationType("", "python", "text"), "");
  assert.equal(fileCreationError(fileCreationName("文".repeat(85), "python")), "File names must be at most 255 UTF-8 bytes");
  assert.equal(fileCreationError(fileCreationName("existing", "text"), ["existing.txt"]), "An item with this name already exists. Choose another name.");
});
