export function createEditorKeyHost({ ipcMain, window }) {
  let focused = false;
  ipcMain.on("solara:editor-focus", (event, value) => {
    const contents = window()?.webContents;
    if (typeof value !== "boolean" || !contents || event.sender !== contents || event.senderFrame !== contents.mainFrame) return;
    focused = value;
    if (!focused) contents.setIgnoreMenuShortcuts(false);
  });
  return {
    attach(contents) {
      const reset = () => { focused = false; contents.setIgnoreMenuShortcuts(false); };
      contents.on("dom-ready", reset);
      contents.on("render-process-gone", reset);
      contents.on("before-input-event", (_event, input) => contents.setIgnoreMenuShortcuts(focused && Boolean(input.control || input.meta)));
    }
  };
}
