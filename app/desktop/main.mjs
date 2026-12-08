import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, safeStorage, screen, session, shell, Tray, utilityProcess } from "electron";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { desktopPort, isFileDownload, isInternalUrl, isAppDisplayUrl, isSolaraBridge, windowBounds } from "./policy.mjs";
import { createNativeAiHost } from "./ai-vault.mjs";
import { createLanguageHost } from "./language.mjs";
import { resolveStartupProxy } from "./startup.mjs";
import { createDraftHost } from "./drafts.mjs";
import { createEditorKeyHost } from "./editor-keys.mjs";
import { createHostControlsHost } from "./host-controls.mjs";
import { createApplicationKeyringHost } from "./app-keyring.mjs";

const directory = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(directory, "..");
app.setName("Solara Workspace");
app.setAppUserModelId("local.solara.workspace");
const userData = process.env.SOLARA_DESKTOP_USER_DATA || path.join(app.getPath("appData"), "Solara Workspace");
mkdirSync(userData, { recursive: true });
app.setPath("userData", userData);
const base = `http://127.0.0.1:${desktopPort(process.env.SOLARA_DESKTOP_PORT)}`;
const statePath = path.join(userData, "window-state.json");
const logPath = path.join(userData, "bridge.log");
let mainWindow, tray, bridge, quitting = false, stopped = false, quitDialog = false, notified = false;
const languageHost = createLanguageHost({ userData, ipcMain, window: () => mainWindow, onChange: () => { if (tray) updateMenus(); } });
const t = languageHost.t;
createDraftHost({ userData, ipcMain, window: () => mainWindow });
const editorKeys = createEditorKeyHost({ ipcMain, window: () => mainWindow });
const hostControls = createHostControlsHost({ ipcMain, window: () => mainWindow, shell, base });
const aiHost = createNativeAiHost({ ipcMain, safeStorage, shell, userData, base, window: () => mainWindow, bridge: () => bridge });
const appKeyringHost = createApplicationKeyringHost({ userData, safeStorage, bridge: () => bridge });

function log(value) {
  try {
    if (existsSync(logPath) && statSync(logPath).size > 2 * 1024 * 1024) writeFileSync(logPath, "");
    appendFileSync(logPath, value);
  } catch {}
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
}

async function requestQuit() {
  if (quitting || quitDialog) return;
  quitDialog = true;
  try {
    showWindow();
    const result = await dialog.showMessageBox(mainWindow, {
      type: "question", title: t("Exit Solara Workspace?"), message: t("Completely quit Solara?"),
      detail: t("Saved editor recovery drafts stay on this computer. Native application windows and terminal sessions will end; save changes in Firefox and VS Code first. Unsaved AI and command input may be lost. Independent background tasks continue in WSL. Close the window instead to keep it in the tray."),
      buttons: [t("Cancel"), t("Quit application")], defaultId: 0, cancelId: 0, noLink: true
    });
    if (result.response === 1) { quitting = true; app.quit(); }
  } finally { quitDialog = false; }
}

async function health() {
  let response;
  try { response = await fetch(base + "/api/health", { signal: AbortSignal.timeout(1500) }); }
  catch (error) {
    if (error.cause?.code === "ECONNREFUSED") return null;
    throw new Error(t("Could not connect to the local service. Check port usage and retry."), { cause: error });
  }
  const value = await response.json().catch(() => null);
  if (!response.ok || !isSolaraBridge(value) || value.features?.embeddedApps !== true || value.features?.nativeAppNetwork !== true || value.features?.nativeAppKeyring !== true || value.features?.desktopFiles !== true) throw new Error(t("The local port is used by another program or an older Solara. That program was not stopped; close the older service and reopen Solara."));
  return value;
}

async function startBridge() {
  log("Checking the local bridge.\n");
  if (await health()) { log("Reusing the existing Solara bridge.\n"); return; }
  const systemProxy = await resolveStartupProxy(url => session.defaultSession.resolveProxy(url), { onFailure: error => log(`System proxy detection skipped: ${error.message}\n`) });
  const proxyMatch = /(?:^|;\s*)PROXY (127\.0\.0\.1|localhost):(\d+)/.exec(systemProxy);
  log("Launching the local bridge.\n");
  bridge = utilityProcess.fork(path.join(root, "server/index.mjs"), ["--serve-dist"], {
    cwd: root, stdio: "pipe", serviceName: "Solara WSL Bridge",
    env: { ...process.env, SOLARA_API_PORT: new URL(base).port, SOLARA_DESKTOP: "1", ...(proxyMatch ? { SOLARA_AI_PROXY: JSON.stringify({ host: proxyMatch[1], port: Number(proxyMatch[2]) }) } : {}) }
  });
  const owner = bridge;
  bridge.on("message", message => { aiHost.receive(message); appKeyringHost.receive(message, owner); });
  let exited = false;
  bridge.stdout.on("data", value => log(value.toString()));
  bridge.stderr.on("data", value => log(value.toString()));
  bridge.on("exit", code => {
    exited = true;
    if (!quitting && mainWindow) {
      log(`Bridge exited with code ${code}.\n`);
      showWindow();
      dialog.showMessageBox(mainWindow, { type: "error", title: t("WSL connection interrupted"), message: t("The local connection service exited unexpectedly."), detail: t("Quit and reopen Solara. Independent background tasks are unaffected.\nDiagnostic log: {0}", {0: logPath}), buttons: [t("Got it")] });
    }
  });
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (exited) throw new Error(t("The local service did not start. Diagnostic log: {0}", {0: logPath}));
    if (await health()) return;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(t("Timed out waiting for the local connection. Diagnostic log: {0}", {0: logPath}));
}

function secureSession() {
  const local = session.defaultSession;
  local.setPermissionRequestHandler((contents, permission, callback) => callback(permission === "clipboard-sanitized-write" && isInternalUrl(contents.getURL(), base)));
  local.setPermissionCheckHandler((contents, permission) => permission === "clipboard-sanitized-write" && Boolean(contents && isInternalUrl(contents.getURL(), base)));
  local.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (details, callback) => callback({ cancel: !isInternalUrl(details.url, base) && !isAppDisplayUrl(details.url, base) }));
  local.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders };
    if (details.resourceType === "mainFrame" && isInternalUrl(details.url, base)) {
      headers["Content-Security-Policy"] = [`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:${new URL(base).port}; object-src 'self' blob:; frame-src 'self' blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`];
    }
    callback({ responseHeaders: headers });
  });
  local.on("will-download", (_event, item) => {
    if (!isFileDownload(item.getURL(), base)) { item.cancel(); return; }
    item.setSaveDialogOptions({ title: t("Save WSL file"), defaultPath: path.join(app.getPath("downloads"), path.basename(item.getFilename())) });
  });
}

function createWindow() {
  let saved;
  try { saved = JSON.parse(readFileSync(statePath, "utf8")); } catch {}
  const area = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)
    ? screen.getDisplayNearestPoint({ x: saved.x, y: saved.y }).workArea : screen.getPrimaryDisplay().workArea;
  mainWindow = new BrowserWindow({
    ...windowBounds(saved, area), minWidth: Math.min(900, area.width), minHeight: Math.min(640, area.height), show: false,
    title: "Solara Workspace", backgroundColor: "#0a0b0f", icon: path.join(directory, "assets/solara.png"),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(directory, "preload.cjs"), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false, allowRunningInsecureContent: false }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  editorKeys.attach(mainWindow.webContents);
  hostControls.attach(mainWindow);
  mainWindow.webContents.on("will-navigate", (event, url) => { if (!isInternalUrl(url, base)) event.preventDefault(); });
  mainWindow.webContents.on("will-attach-webview", event => event.preventDefault());
  mainWindow.webContents.on("will-prevent-unload", event => {
    if (quitting || dialog.showMessageBoxSync(mainWindow, { type: "warning", title: t("Unsaved changes"), message: t("Reload the interface? Saved editor recovery drafts will be kept locally. Linux files will not be changed."), buttons: [t("Keep editing"), t("Reload interface")], defaultId: 0, cancelId: 0 }) === 1) event.preventDefault();
  });
  mainWindow.on("close", event => {
    try { writeFileSync(statePath, JSON.stringify({ ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized(), fullscreen: mainWindow.isFullScreen() })); } catch {}
    if (!quitting) {
      event.preventDefault(); mainWindow.hide();
      if (!notified) { tray?.displayBalloon({ title: t("Solara is still running in the background"), content: t("Terminal sessions are preserved. Click the tray icon to reopen, or use its menu to quit completely."), respectQuietTime: true }); notified = true; }
    }
  });
  mainWindow.once("ready-to-show", () => { if (saved?.maximized) mainWindow.maximize(); if (saved?.fullscreen === true) mainWindow.setFullScreen(true); showWindow(); });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    log(`Renderer exited: ${details.reason}\n`);
    if (!quitting) dialog.showMessageBox(mainWindow, { type: "error", message: t("The renderer exited. Reopen Solara. Terminal connections and background tasks may still be running."), buttons: [t("Got it")] });
  });
  return mainWindow.loadURL(base + "/");
}

function createTrayAndMenu() {
  const image = nativeImage.createFromPath(path.join(directory, "assets/solara.png"));
  tray = new Tray(image.resize({ width: 20, height: 20 }));
  tray.on("click", showWindow);
  updateMenus();
}

function updateMenus() {
  tray.setToolTip(t("Solara Workspace · WSL desktop"));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t("Open Solara"), click: showWindow }, { type: "separator" },
    { label: t("Quit application…"), click: () => void requestQuit() }
  ]));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "Solara", submenu: [{ label: t("Show main window"), click: showWindow }, { label: t("Hide to tray"), click: () => mainWindow?.close() }, { type: "separator" }, { label: t("Quit application…"), accelerator: "CommandOrControl+Q", click: () => void requestQuit() }] },
    { label: t("Edit"), submenu: [{ role: "undo", label: t("Undo") }, { role: "redo", label: t("Redo") }, { type: "separator" }, { role: "cut", label: t("Cut") }, { role: "copy", label: t("Copy") }, { role: "paste", label: t("Paste") }, { role: "selectAll", label: t("Select all") }] },
    { label: t("View"), submenu: [{ role: "reload", label: t("Reload interface") }, { role: "togglefullscreen", label: t("Fullscreen"), accelerator: "F11" }, { role: "resetZoom", label: t("Actual size") }, { role: "zoomIn", label: t("Zoom in") }, { role: "zoomOut", label: t("Zoom out") }, ...(!app.isPackaged ? [{ role: "toggleDevTools", label: t("Developer tools") }] : [])] }
  ]));
}

async function stopBridge() {
  if (!bridge) return;
  const child = bridge; bridge = null;
  await new Promise(resolve => {
    const timer = setTimeout(() => { child.kill(); resolve(); }, 12000);
    child.once("exit", () => { clearTimeout(timer); resolve(); });
    try { child.postMessage({ type: "shutdown" }); } catch { child.kill(); clearTimeout(timer); resolve(); }
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", showWindow);
  app.on("activate", showWindow);
  app.on("window-all-closed", () => {});
  app.on("before-quit", event => {
    if (!quitting) { event.preventDefault(); void requestQuit(); return; }
    if (!stopped) {
      event.preventDefault();
      hostControls.close();
      void stopBridge().finally(() => { stopped = true; session.defaultSession.flushStorageData(); tray?.destroy(); app.quit(); });
    }
  });
  app.whenReady().then(async () => {
    log("Electron is ready. Starting Solara.\n");
    nativeTheme.themeSource = "dark";
    await startBridge();
    try { await aiHost.restore(); } catch (error) { log("Saved AI settings were not restored; re-enter them in the login panel.\n"); }
    secureSession(); createTrayAndMenu(); await createWindow();
  }).catch(async error => {
    log(String(error.stack || error) + "\n");
    quitting = true;
    await dialog.showMessageBox({ type: "error", title: t("Solara could not start"), message: error.message, detail: t("Diagnostic log: {0}", {0: logPath}), buttons: [t("Close")] });
    app.quit();
  });
}
