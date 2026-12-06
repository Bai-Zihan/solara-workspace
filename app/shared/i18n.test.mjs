import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import postcss from "postcss";
import { messages, hasMessage, isLanguage, translate, translateKnown } from "./i18n.mjs";

test("all interface messages have English and Chinese with matching parameters", () => {
  const seen = new Map();
  const tokens = value => [...value.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
  for (const [en, zh] of messages) {
    assert.ok(en.trim() && zh.trim(), "Translations cannot be blank");
    assert.ok(!/\p{Script=Han}/u.test(en), `Chinese in English catalog: ${en}`);
    assert.deepEqual(tokens(en), tokens(zh), `Parameter mismatch: ${en}`);
    if (seen.has(en)) assert.equal(zh, seen.get(en), `Conflicting translation: ${en}`);
    seen.set(en, zh);
  }
});

test("formatting preserves names, paths, input and code rather than translating arguments", () => {
  const name = "Settings/设置 <script>你好</script>";
  assert.equal(translate("zh-CN", "Files - {0}", { 0: name }), "文件 - " + name);
  assert.equal(translate("en", "文件 - {0}", { 0: name }), "Files - " + name);
  assert.equal(translate("zh-CN", "Confirm {0}", { 0: "install" }), "确认安装");
  assert.equal(translate("en", "{0} {1}?", { 0: "停止", 1: name }), "Stop " + name + "?");
});

test("application notifications can switch language without losing their values", () => {
  const message = translate("zh-CN", "Copied {0} item(s)", { 0: 3 });
  assert.equal(translateKnown("en", message), "Copied 3 item(s)");
  assert.equal(translateKnown("zh-CN", "Files - English project"), "文件 - English project");
  assert.equal(translateKnown("en", "未知系统故障，保留原始输出"), null);
  assert.equal(translateKnown("zh-CN", "Unexpected errors"), null);
  assert.equal(translate("zh-CN", "Enter a valid API key without spaces"), "请输入不含空格的有效 API 密钥");
});

test("only explicitly supported locale identifiers are accepted", () => {
  for (const value of ["zh-CN", "en"]) assert.equal(isLanguage(value), true);
  for (const value of ["en-US", "../en", "zh", "", {}, null, 1]) assert.equal(isLanguage(value), false);
});

test("fixed JSX text, accessible labels and message keys cannot bypass localization", () => {
  const components = new URL("../src/components/", import.meta.url);
  const files = [new URL("../src/App.tsx", import.meta.url), ...readdirSync(components).filter(name => name.endsWith(".tsx")).map(name => new URL(name, components))];
  const properNames = new Set(["Solara", "Codex", "OpenAI API", "DeepSeek API", "WSL", "systemd", "Linux PTY / UTF-8"]);
  const examples = new Set(["npm run api", "python3 script.py", "~/projects/my-app", "/home/... / ~/projects", "Ctrl+C", "Ctrl+X", "Ctrl+V"]);
  const missing = [];
  for (const file of files) {
    if (["Icon.tsx", "LauncherIcon.tsx"].some(name => file.pathname.endsWith(name))) continue;
    const source = ts.createSourceFile(file.pathname, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const at = node => file.pathname.split("/").at(-1) + ":" + (source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
    const literal = (text, node) => {
      if (/[\p{L}]/u.test(text) && !properNames.has(text) && !examples.has(text)) missing.push(`${at(node)}: ${text}`);
    };
    function visit(node) {
      if (ts.isCallExpression(node) && node.expression.getText(source) === "t") {
        const check = value => {
          if (ts.isStringLiteral(value) && !hasMessage(value.text)) missing.push(`${at(value)}: missing dictionary key ${value.text}`);
          else if (ts.isConditionalExpression(value)) { check(value.whenTrue); check(value.whenFalse); }
        };
        if (node.arguments[0]) check(node.arguments[0]);
      }
      if (ts.isJsxText(node)) literal(node.text.replace(/\s+/g, " ").trim(), node);
      if (ts.isJsxAttribute(node) && ["title", "placeholder", "aria-label", "alt"].includes(node.name.text) && node.initializer && ts.isStringLiteral(node.initializer)) literal(node.initializer.text, node);
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  assert.deepEqual(missing, []);
});

test("CSS cannot inject unlocalized table headings or labels", () => {
  const directories = [new URL("../src/", import.meta.url), new URL("../src/components/", import.meta.url)];
  for (const directory of directories) for (const name of readdirSync(directory).filter(name => name.endsWith(".css"))) {
    postcss.parse(readFileSync(new URL(name, directory), "utf8")).walkDecls("content", declaration => {
      assert.ok(!/[A-Za-z\p{Script=Han}]/u.test(declaration.value), `Fixed CSS text in ${name}: ${declaration.value}`);
    });
  }
});
