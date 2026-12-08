const { contextBridge, ipcRenderer } = require("electron");

const reportEditorFocus = () => ipcRenderer.send("solara:editor-focus", Boolean(document.activeElement?.matches(".code-editor .cm-content, .native-application-display canvas")));
document.addEventListener("focusin", reportEditorFocus);
document.addEventListener("focusout", () => queueMicrotask(reportEditorFocus));
window.addEventListener("blur", () => ipcRenderer.send("solara:editor-focus", false));

contextBridge.exposeInMainWorld("solaraDesktop", Object.freeze({
  isDesktop: true,
  hostState: () => ipcRenderer.invoke("solara:host-state"),
  hostAction: input => ipcRenderer.invoke("solara:host-action", input),
  openHostSettings: target => ipcRenderer.invoke("solara:host-open-settings", target),
  windowState: () => ipcRenderer.invoke("solara:window-state"),
  setFullscreen: value => ipcRenderer.invoke("solara:window-fullscreen", value),
  onHostChanged: listener => {
    const receive = () => listener();
    ipcRenderer.on("solara:host-changed", receive);
    return () => ipcRenderer.removeListener("solara:host-changed", receive);
  },
  onWindowChanged: listener => {
    const receive = (_event, state) => { if (typeof state?.fullscreen === "boolean") listener({ fullscreen: state.fullscreen }); };
    ipcRenderer.on("solara:window-changed", receive);
    return () => ipcRenderer.removeListener("solara:window-changed", receive);
  },
  getDraft: input => ipcRenderer.invoke("solara:draft-get", input),
  putDraft: input => ipcRenderer.invoke("solara:draft-put", input),
  removeDraft: input => ipcRenderer.invoke("solara:draft-remove", input),
  flushDrafts: changes => ipcRenderer.sendSync("solara:draft-flush", changes),
  getLanguage: () => ipcRenderer.invoke("solara:language-get"),
  setLanguage: language => ipcRenderer.invoke("solara:language-set", language),
  onLanguageChanged: listener => {
    const receive = (_event, language) => { if (language === "zh-CN" || language === "en") listener(language); };
    ipcRenderer.on("solara:language-changed", receive);
    return () => ipcRenderer.removeListener("solara:language-changed", receive);
  },
  aiSettings: () => ipcRenderer.invoke("solara:ai-settings"),
  configureAi: input => ipcRenderer.invoke("solara:ai-configure", input),
  openLogin: url => ipcRenderer.invoke("solara:open-login", url)
}));
