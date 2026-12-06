import { useEffect, useRef, useState } from "react";
import { Compartment, EditorState, Transaction } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, indentOnInput, LanguageDescription, syntaxHighlighting } from "@codemirror/language";
import { findNext, findPrevious, getSearchQuery, replaceAll, replaceNext, search, SearchQuery, setSearchQuery } from "@codemirror/search";
import { getCM, vim, Vim, type CodeMirror } from "@replit/codemirror-vim";
import { languages } from "@codemirror/language-data";
import { tags } from "@lezer/highlight";
import { getLanguage, knownMessage, t } from "../lib/i18n";
import { setEditorFontSize, useEditorFontSize } from "../lib/workbench";
import "./code-editor.css";

export interface EditorPosition { anchor: number; head: number; scrollTop: number }
type Host = { save: () => Promise<boolean>; close: () => void };
const hosts = new WeakMap<CodeMirror, Host>();
function write(cm: CodeMirror, arguments_: string | undefined, close = false) {
  if (arguments_?.trim()) { cm.openNotification(document.createTextNode(t("Save uses the current file path. Use the file manager to rename it.")), { duration: 5000 }); return; }
  const host = hosts.get(cm);
  if (host) void host.save().then(saved => { if (saved && close) host.close(); });
}
Vim.defineEx("write", "w", (cm, params) => write(cm as CodeMirror, params.argString));
Vim.defineEx("wq", "wq", (cm, params) => write(cm as CodeMirror, params.argString, true));
Vim.defineEx("xit", "x", (cm, params) => write(cm as CodeMirror, params.argString, true));
Vim.defineEx("quit", "q", cm => hosts.get(cm as CodeMirror)?.close());

const highlight = HighlightStyle.define([
  { tag: tags.comment, color: "#8099a6", fontStyle: "italic" },
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: "#b69bc9" },
  { tag: [tags.string, tags.special(tags.string)], color: "#b3c99e" },
  { tag: [tags.number, tags.bool, tags.null], color: "#d7ae82" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#95c3d2" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "#d1bc8c" },
  { tag: [tags.definition(tags.variableName), tags.attributeName], color: "#c4b2cf" },
  { tag: tags.propertyName, color: "#c7c3d2" },
  { tag: [tags.operator, tags.punctuation], color: "#b0abbc" },
  { tag: tags.heading, color: "#c4b0d5", fontWeight: "bold" },
  { tag: tags.link, color: "#92bdc6", textDecoration: "underline" },
  { tag: tags.invalid, color: "#dc939c" }
]);
const theme = EditorView.theme({
  "&": { height: "100%", color: "#dedbe5", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { overflow: "auto", fontFamily: "var(--mono)", lineHeight: "1.75" },
  ".cm-content": { padding: "14px 0", caretColor: "#d4bfdf" },
  ".cm-line": { padding: "0 16px" },
  ".cm-gutters": { backgroundColor: "#111217", color: "#777181", borderRight: "1px solid #ffffff0d" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 16px", minWidth: "42px" },
  ".cm-activeLine": { backgroundColor: "#ffffff04" },
  ".cm-activeLineGutter": { backgroundColor: "#ffffff06", color: "#c8b9d0" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "#74558d55" },
  ".cm-cursor": { borderLeftColor: "#d4bfdf" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "#74558d45", outline: "1px solid #9b80af65" },
  ".cm-searchMatch": { backgroundColor: "#ae97513b", outline: "1px solid #b7a16b44" },
  ".cm-searchMatch-selected": { backgroundColor: "#a88ebf65" },
  ".cm-panels": { backgroundColor: "#18171e", color: "#dedbe5" }
}, { dark: true });
const phraseKeys = ["Selection deleted", "Control character", "Folded lines", "Unfolded lines", "to", "folded code", "unfold", "Fold line", "Unfold line", "close"];
const uiExtensions = () => [
  EditorState.phrases.of(Object.fromEntries(phraseKeys.map(key => [key, t(key)]))),
  EditorView.contentAttributes.of({ "aria-label": t("File contents") })
];
const editingExtensions = (readOnly: boolean) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly), EditorView.contentAttributes.of({ "aria-readonly": String(readOnly), tabindex: "0" })];
function fileLanguage(path: string) {
  const name = path.split("/").at(-1) || "";
  if (/^(\.bashrc|\.bash_profile|\.profile|\.zshrc|\.env(?:\..*)?)$/.test(name)) return languages.find(value => value.name === "Shell") || null;
  return LanguageDescription.matchFilename(languages, name);
}
function localizeVimDialog(template: Node) {
  const walker = document.createTreeWalker(template, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (walker.currentNode.parentElement?.closest("strong")) continue;
    const localized = knownMessage(walker.currentNode.nodeValue || "");
    if (localized) walker.currentNode.nodeValue = localized;
  }
  if (template instanceof Element) template.querySelector("input")?.setAttribute("aria-label", t("Vim command or search"));
}

export function CodeEditor({ path, value, readOnly, onChange, onSave, onClose, onPosition, restorePosition }: {
  path: string; value: string; readOnly: boolean; onChange: (text: string) => void; onSave: () => Promise<boolean>;
  onClose: () => void; onPosition: (position: EditorPosition) => void; restorePosition?: EditorPosition & { token: number };
}) {
  const parent = useRef<HTMLDivElement>(null), editor = useRef<EditorView | null>(null), searchInput = useRef<HTMLInputElement>(null), lineInput = useRef<HTMLInputElement>(null);
  const callbacks = useRef({ onChange, onSave, onClose, onPosition }); callbacks.current = { onChange, onSave, onClose, onPosition };
  const compartments = useRef({ syntax: new Compartment(), editing: new Compartment(), ui: new Compartment(), font: new Compartment() });
  const initial = useRef({ value, readOnly });
  const [cursor, setCursor] = useState({ line: 1, column: 1 }), [mode, setMode] = useState("normal");
  const [syntax, setSyntax] = useState(""), [syntaxUnavailable, setSyntaxUnavailable] = useState(false);
  const [panel, setPanel] = useState<"find" | "replace" | "line" | null>(null);
  const [query, setQuery] = useState(""), [replacement, setReplacement] = useState(""), [matchCase, setMatchCase] = useState(false);
  const [matches, setMatches] = useState(0), [lineValue, setLineValue] = useState(""), [lineError, setLineError] = useState(false), [preferenceError, setPreferenceError] = useState(false);
  const countTimer = useRef(0), panelRef = useRef(panel); panelRef.current = panel;
  const language = getLanguage(), fontSize = useEditorFontSize();

  useEffect(() => {
    if (!parent.current) return;
    let bound: CodeMirror | null = null;
    const modeChange = (event: { mode: string; subMode?: string }) => setMode(event.subMode ? `${event.mode}-${event.subMode}` : event.mode);
    function bindVim(view: EditorView) {
      const cm = getCM(view);
      if (!cm || cm === bound) return;
      if (bound) { hosts.delete(bound); bound.off("vim-mode-change", modeChange); }
      bound = cm;
      hosts.set(cm, { save: () => callbacks.current.onSave(), close: () => callbacks.current.onClose() });
      cm.on("vim-mode-change", modeChange);
      const originalDialog = cm.openDialog.bind(cm), originalNotification = cm.openNotification.bind(cm);
      cm.openDialog = (template, callback, options) => {
        localizeVimDialog(template);
        template.addEventListener("mousedown", () => queueMicrotask(() => localizeVimDialog(template)));
        return originalDialog(template, callback, options);
      };
      cm.openNotification = (template, options) => {
        if (getLanguage() !== "en") {
          const message = template instanceof Element ? template.querySelector(".cm-vim-message") : null;
          const target = message || template;
          target.textContent = knownMessage(target.textContent || "") || t("Vim could not complete this command. Check its arguments.");
          if (message && template.childNodes.length > 1) template.lastChild!.textContent = t("Press Enter to continue");
        }
        return originalNotification(template, options);
      };
    }
    function count() {
      clearTimeout(countTimer.current);
      countTimer.current = window.setTimeout(() => {
        const instance = editor.current;
        if (!instance || !["find", "replace"].includes(panelRef.current || "")) return;
        const query = getSearchQuery(instance.state);
        let count = 0;
        if (query.valid) { const cursor = query.getCursor(instance.state); while (!cursor.next().done && count <= 1000) count++; }
        setMatches(count);
      }, 150);
    }
    const instance = new EditorView({ parent: parent.current, state: EditorState.create({
      doc: initial.current.value,
      extensions: [
        vim({ status: false }), theme, lineNumbers(), highlightActiveLine(), drawSelection(), history(), indentOnInput(), bracketMatching(), search(),
        syntaxHighlighting(highlight), compartments.current.syntax.of([]),
        compartments.current.editing.of(editingExtensions(initial.current.readOnly)), compartments.current.ui.of(uiExtensions()),
        compartments.current.font.of(EditorView.theme({ "&": { fontSize: `${fontSize}px` } })),
        keymap.of([{ key: "Mod-s", run: () => { void callbacks.current.onSave(); return true; } },
          { key: "F3", run: findNext }, { key: "Shift-F3", run: findPrevious }, ...defaultKeymap, ...historyKeymap]),
        EditorView.domEventHandlers({ scroll: () => { const selection = instance.state.selection.main; callbacks.current.onPosition({ anchor: selection.anchor, head: selection.head, scrollTop: instance.scrollDOM.scrollTop }); } }),
        EditorView.updateListener.of(update => {
          // Reconfiguration can replace the Vim adapter; keep host commands bound to the live one.
          bindVim(update.view);
          if (update.docChanged && !update.transactions.some(tr => tr.annotation(Transaction.remote))) callbacks.current.onChange(update.state.doc.toString());
          if (update.docChanged || update.selectionSet) {
            const selection = update.state.selection.main, line = update.state.doc.lineAt(selection.head);
            setCursor({ line: line.number, column: selection.head - line.from + 1 });
            callbacks.current.onPosition({ anchor: selection.anchor, head: selection.head, scrollTop: update.view.scrollDOM.scrollTop });
          }
          if (update.docChanged || update.transactions.some(tr => tr.effects.some(effect => effect.is(setSearchQuery)))) count();
        })
      ]
    }) });
    editor.current = instance;
    bindVim(instance);
    return () => { clearTimeout(countTimer.current); if (bound) { hosts.delete(bound); bound.off("vim-mode-change", modeChange); } editor.current = null; instance.destroy(); };
  }, []);

  useEffect(() => {
    const instance = editor.current;
    if (instance && instance.state.doc.toString() !== value) instance.dispatch({ changes: { from: 0, to: instance.state.doc.length, insert: value }, annotations: [Transaction.addToHistory.of(false), Transaction.remote.of(true)] });
  }, [value]);
  useEffect(() => { editor.current?.dispatch({ effects: compartments.current.editing.reconfigure(editingExtensions(readOnly)) }); }, [readOnly]);
  useEffect(() => {
    editor.current?.dispatch({ effects: compartments.current.ui.reconfigure(uiExtensions()) });
    const dialog = editor.current && getCM(editor.current)?.state.dialog;
    if (dialog) localizeVimDialog(dialog);
  }, [language]);
  useEffect(() => { editor.current?.dispatch({ effects: compartments.current.font.reconfigure(EditorView.theme({ "&": { fontSize: `${fontSize}px` } })) }); }, [fontSize]);
  useEffect(() => {
    const instance = editor.current;
    if (!instance || !restorePosition) return;
    const length = instance.state.doc.length;
    instance.dispatch({ selection: { anchor: Math.min(length, restorePosition.anchor), head: Math.min(length, restorePosition.head) } });
    instance.requestMeasure({ read: () => restorePosition.scrollTop, write: top => { instance.scrollDOM.scrollTop = top; } });
  }, [restorePosition?.token]);
  useEffect(() => {
    const instance = editor.current;
    if (!instance) return;
    let active = true;
    const description = fileLanguage(path);
    setSyntax(description?.name || ""); setSyntaxUnavailable(false);
    instance.dispatch({ effects: compartments.current.syntax.reconfigure([]) });
    if (description) void description.load().then(support => { if (active) instance.dispatch({ effects: compartments.current.syntax.reconfigure(support) }); }).catch(() => { if (active) setSyntaxUnavailable(true); });
    return () => { active = false; };
  }, [path]);
  useEffect(() => {
    if (panel === "line") { lineInput.current?.focus(); lineInput.current?.select(); }
    else if (panel) { searchInput.current?.focus(); searchInput.current?.select(); }
    editor.current?.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: panel === "find" || panel === "replace" ? query : "", replace: replacement, caseSensitive: matchCase, literal: true })) });
  }, [panel]);
  useEffect(() => {
    if (panel === "find" || panel === "replace") editor.current?.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: query, replace: replacement, caseSensitive: matchCase, literal: true })) });
  }, [query, replacement, matchCase]);

  function closePanel() { setPanel(null); editor.current?.focus(); }
  function showPanel(next: typeof panel) {
    const instance = editor.current;
    if (instance) { const selection = instance.state.selection.main; if (!selection.empty) setQuery(instance.state.sliceDoc(selection.from, selection.to).slice(0, 512)); }
    setLineError(false); setLineValue(String(cursor.line)); setPanel(next);
  }
  function goToLine() {
    const instance = editor.current, number = Number(lineValue);
    if (!instance || !/^\d+$/.test(lineValue) || !Number.isInteger(number) || number < 1 || number > instance.state.doc.lines) { setLineError(true); return; }
    const from = instance.state.doc.line(number).from;
    instance.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: "center" }) }); closePanel();
  }
  const modeLabel = mode.startsWith("visual") ? mode.includes("block") ? t("Visual block") : mode.includes("line") ? t("Visual line") : t("Visual mode") : mode === "insert" ? t("Insert mode") : mode === "replace" ? t("Replace mode") : t("Normal mode");
  return <div className="code-editor" data-syntax-language={syntax || "plain"} data-vim-mode={mode}>
    <div className="code-editor-tools">
      <button title={t("Vim: / to find, n and N for matches")} onClick={() => showPanel("find")}>{t("Find")}</button>
      <button title={t("Vim: :%s/old/new/g to replace all")} onClick={() => showPanel("replace")}>{t("Find and replace")}</button>
      <button title={t("Vim: :number to go to a line")} onClick={() => showPanel("line")}>{t("Go to line")}</button>
      <label>{t("Font size")}<select aria-label={t("Font size")} value={fontSize} onChange={event => setPreferenceError(!setEditorFontSize(Number(event.target.value)))}>{Array.from({ length: 19 }, (_, index) => index + 10).map(size => <option key={size} value={size}>{size}</option>)}</select></label>
    </div>
    {preferenceError && <div className="editor-help" role="alert">{t("Font size changed for this session but could not be saved.")}</div>}
    {panel && <form className="editor-search" onSubmit={event => { event.preventDefault(); if (panel === "line") goToLine(); else if (editor.current) findNext(editor.current); }} onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closePanel(); } }}>
      {panel === "line" ? <>
        <input ref={lineInput} type="text" inputMode="numeric" aria-label={t("Line number")} value={lineValue} onChange={event => { setLineValue(event.target.value); setLineError(false); }} />
        <button type="submit">{t("Go")}</button>{lineError && <span role="alert">{t("Enter a valid line number")}</span>}
      </> : <>
        <input ref={searchInput} aria-label={t("Find text")} value={query} maxLength={512} onChange={event => setQuery(event.target.value)} />
        <button type="button" disabled={!query} onClick={() => editor.current && findPrevious(editor.current)}>{t("Previous match")}</button><button type="submit" disabled={!query}>{t("Next match")}</button>
        <label><input type="checkbox" checked={matchCase} onChange={event => setMatchCase(event.target.checked)} />{t("Match case")}</label>
        <span role="status">{matches > 1000 ? t("Over 1000 matches") : t("{0} matches", { 0: matches })}</span>
        {panel === "replace" && <div className="editor-replace-row"><input aria-label={t("Replace with")} value={replacement} onChange={event => setReplacement(event.target.value)} /><button type="button" disabled={readOnly || !query} onClick={() => editor.current && replaceNext(editor.current)}>{t("Replace next")}</button><button type="button" disabled={readOnly || !query} onClick={() => editor.current && replaceAll(editor.current)}>{t("Replace all")}</button></div>}
      </>}
      <button type="button" className="editor-search-close" onClick={closePanel}>{t("Close")}</button>
    </form>}
    <div className="code-editor-host" ref={parent} />
    <div className="code-editor-status"><span className="vim-mode" aria-live="polite">{modeLabel}</span><span data-i18n-content="name">{syntax ? syntax === "Shell" ? t("Shell script") : syntax : t("Plain text")}</span><button disabled={readOnly} title={t("Vim: i to edit, Esc to return, :w or Ctrl+S to save")} onClick={() => { const cm = editor.current && getCM(editor.current); if (cm) { Vim.handleKey(cm, "<Esc>", "user"); Vim.handleKey(cm, "i", "user"); cm.focus(); } }}>{t("Edit (i)")}</button><span>{syntaxUnavailable ? t("Syntax highlighting unavailable. Text editing still works.") : t("Line {0}, column {1}", { 0: cursor.line, 1: cursor.column })}</span></div>
  </div>;
}
