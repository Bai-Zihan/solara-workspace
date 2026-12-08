import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInThisContext } from "node:vm";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const filename = new URL("../src/components/LauncherIcon.tsx", import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
});
const component = { exports: {} };
runInThisContext(`(function(require, module, exports) { ${outputText}\n})`)(createRequire(filename), component, component.exports);
const { LauncherIcon } = component.exports;
const names = ["home", "folder", "terminal", "book", "spark", "apps", "box", "settings", "recycle", "package", "activity"];

test("all launcher identities render lightweight Classic artwork in both sizes", () => {
  for (const icon of names) for (const compact of [false, true]) {
    const html = renderToStaticMarkup(createElement(LauncherIcon, { icon, compact }));
    assert.ok(html.includes(`data-launcher="${icon}"`));
    assert.match(html, /data-icon-style="classic"/);
    assert.match(html, /aria-hidden="true"/);
    assert.match(html, /viewBox="0 0 96 96"/);
    assert.equal(html.includes('class="launcher-icon compact"'), compact);
    assert.doesNotMatch(html, /<(?:image|filter|script|foreignObject|animate)\b|NaN|Infinity/);
  }
});

test("multiple windows keep all gradient and cutout references local and unique", () => {
  const html = renderToStaticMarkup(createElement("div", null, ...[...names, ...names].map((icon, index) => createElement(LauncherIcon, { icon, key: index }))));
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const references = [...html.matchAll(/url\(#([^)]+)\)/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(references.length > names.length);
  for (const id of references) assert.ok(ids.includes(id), `Missing paint or cutout: ${id}`);
  assert.equal([...html.matchAll(/<mask\b/g)].length, 2);
});

test("Firefox and VS Code keep their original application icons instead of themed artwork", () => {
  for (const [icon, name] of [["browser", "firefox"], ["editor", "vscode"]]) for (const compact of [false, true]) {
    const html = renderToStaticMarkup(createElement(LauncherIcon, { icon, compact }));
    assert.match(html, /data-icon-style="native"/);
    assert.ok(html.includes(`src="/app-icons/${name}.png"`));
    assert.match(html, /aria-hidden="true"/);
    assert.doesNotMatch(html, /<svg|<filter/);
  }
});
