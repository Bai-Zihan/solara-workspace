import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { DesktopShortcuts } from "./components/DesktopShortcuts";
import { Dock } from "./components/Dock";
import { FeatureWindow } from "./components/FeatureWindow";
import { SystemRail } from "./components/SystemRail";
import { TerminalWindow } from "./components/TerminalWindow";
import { TopBar } from "./components/TopBar";
import type { ResizeDirection } from "./components/WindowResizeHandles";
import { WallpaperSurface } from "./components/WallpaperSurface";
import { activateNativeApplication, closeNativeApplication, getNativeApplications, getStatus } from "./lib/api";
import { flushDraft } from "./lib/drafts";
import { readDesktopWindows, saveDesktopWindows, saveWorkspace, touchRecentFile, type SavedWorkspace } from "./lib/workbench";
import { MAX_WINDOWS, mergeWorkspaceWindows } from "../shared/work-state.mjs";
import { useLanguage, t, windowTitle } from "./lib/i18n";
import {
  applyAppearanceVariables,
  DEFAULT_APPEARANCE,
  loadAppearance,
  saveAppearancePreference
} from "./lib/appearance";
import type {
  AppearanceState,
  AssistantRequest,
  DesktopWindow,
  DesktopAppId,
  DesktopAppRequest,
  NativeAppSession,
  FeatureSurface,
  ShellRequest,
  StatusPayload,
  TaskPlan,
  TerminalSession,
  OperationRequest,
  WindowSummary,
  WorkspaceTab
} from "./types";
const DesktopAppLauncher = lazy(() => import("./components/DesktopAppLauncher").then(module => ({ default: module.DesktopAppLauncher })));
const NativeApplicationWindow = lazy(() => import("./components/NativeApplicationWindow").then(module => ({ default: module.NativeApplicationWindow })));

const surfaceTitles: Record<FeatureSurface, string> = {
  files: "Files",
  viewer: "File Preview",
  software: "Software",
  containers: "Containers",
  system: "Settings",
  maintenance: "Packages & maintenance",
  activity: "Activity Monitor",
  operations: "操作中心",
  assistant: "Codex 助手",
  application: "Linux application"
};

function initialWindowSize(kind: DesktopWindow["kind"], surface?: FeatureSurface) {
  const viewportWidth = typeof window === "undefined" ? 1600 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 900 : window.innerHeight;
  const availableWidth = Math.max(360, viewportWidth - 40);
  const availableHeight = Math.max(440, viewportHeight - 70);

  if (kind === "terminal") {
    return {
      width: Math.min(availableWidth, Math.max(620, Math.min(viewportWidth * 0.64, 1040))),
      height: Math.min(availableHeight, Math.max(520, Math.min(viewportHeight * 0.76, 745)))
    };
  }

  if (surface === "files" || surface === "operations" || surface === "assistant") {
    return {
      width: Math.min(availableWidth, Math.max(700, Math.min(viewportWidth * 0.73, 1140))),
      height: Math.min(availableHeight, Math.max(500, Math.min(viewportHeight * 0.71, 690)))
    };
  }

  if (surface === "system") {
    return {
      width: Math.min(availableWidth, Math.max(720, Math.min(viewportWidth * 0.74, 1160))),
      height: Math.min(availableHeight, Math.max(520, Math.min(viewportHeight * 0.78, 780)))
    };
  }

  return {
    width: Math.min(availableWidth, Math.max(620, Math.min(viewportWidth * 0.64, 1040))),
    height: Math.min(availableHeight, Math.max(500, Math.min(viewportHeight * 0.76, 745)))
  };
}

function initialPosition(index: number, width: number, height: number) {
  const viewportWidth = typeof window === "undefined" ? 1600 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 900 : window.innerHeight;
  const cascade = (index % 5) * 28;
  const preferredX = Math.max(118, Math.round(viewportWidth * 0.153)) + cascade;
  const preferredY = Math.max(62, Math.round(viewportHeight * 0.108)) + cascade;
  return {
    x: Math.min(preferredX, Math.max(12, viewportWidth - width - 16)),
    y: Math.min(preferredY, Math.max(48, viewportHeight - height - 16))
  };
}

function makeTerminalWindow(id: string, layer: number, index: number, tab: WorkspaceTab): DesktopWindow {
  const size = initialWindowSize("terminal");
  return {
    id,
    kind: "terminal",
    title: index > 1 ? `Terminal ${index}` : "Terminal",
    tab,
    minimized: false,
    maximized: false,
    layer,
    ...size,
    ...initialPosition(index - 1, size.width, size.height),
    incomingPlan: null,
    incomingCommand: null
  };
}

const TERMINAL_WINDOWS_KEY = "solara.terminal-windows.v1";
function loadTerminalWindows(): DesktopWindow[] {
  try {
    const saved = JSON.parse(localStorage.getItem(TERMINAL_WINDOWS_KEY) || "null");
    if (Array.isArray(saved)) return saved.slice(0, 12).filter(item => typeof item.id === "string" && item.id.startsWith("terminal-")).map((item, index) => {
      const window = makeTerminalWindow(item.id, 10 + index, index + 1, ["terminal", "guide", "tasks"].includes(item.tab) ? item.tab : "terminal");
      for (const field of ["x", "y", "width", "height"] as const) {
        if (Number.isFinite(item[field]) && item[field] >= 0 && item[field] < 10000) window[field] = item[field];
      }
      window.width = Math.max(280, Math.min(window.width, globalThis.innerWidth - 24));
      window.height = Math.max(400, Math.min(window.height, globalThis.innerHeight - 60));
      window.x = Math.max(12, Math.min(window.x, globalThis.innerWidth - window.width - 12));
      window.y = Math.max(44, Math.min(window.y, globalThis.innerHeight - Math.min(window.height, 200)));
      return { ...window, title: typeof item.title === "string" ? item.title.slice(0, 80) : window.title, minimized: Boolean(item.minimized), maximized: Boolean(item.maximized),
        terminalSessionId: typeof item.terminalSessionId === "string" ? item.terminalSessionId : undefined };
    });
  } catch { /* A fresh window remains available if saved layout data is invalid. */ }
  return [makeTerminalWindow("terminal-1", 10, 1, "terminal")];
}

function makeFeatureWindow(
  id: string,
  layer: number,
  index: number,
  surface: FeatureSurface,
  initialPath?: string
): DesktopWindow {
  const size = initialWindowSize("feature", surface);
  return {
    id,
    kind: "feature",
    title: surfaceTitles[surface],
    surface,
    path: initialPath,
    minimized: false,
    maximized: false,
    layer,
    ...size,
    ...initialPosition(index, size.width, size.height)
  };
}

function followPointer(
  pointerId: number,
  element: HTMLElement,
  onMove: (event: PointerEvent) => void,
  onEnd: () => void
) {
  let frame = 0;
  let latestEvent: PointerEvent | null = null;
  let ended = false;
  const flush = () => {
    frame = 0;
    if (!latestEvent) return;
    onMove(latestEvent);
    latestEvent = null;
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    latestEvent = event;
    if (!frame) frame = window.requestAnimationFrame(flush);
  };
  const end = () => {
    if (ended) return;
    ended = true;
    window.cancelAnimationFrame(frame);
    flush();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", release);
    window.removeEventListener("pointercancel", release);
    window.removeEventListener("blur", end);
    element.removeEventListener("lostpointercapture", end);
    if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
    element.classList.remove("interacting");
    onEnd();
  };
  const release = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    if (event.type === "pointerup") latestEvent = event;
    end();
  };
  element.classList.add("interacting");
  element.setPointerCapture(pointerId);
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);
  window.addEventListener("blur", end);
  element.addEventListener("lostpointercapture", end);
  return end;
}

export default function App() {
  const [language] = useLanguage();
  const nextLayer = useRef(11);
  const pointerCleanup = useRef<(() => void) | null>(null);
  const refreshing = useRef(false);
  const [interacting, setInteracting] = useState(false);
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [bridgeError, setBridgeError] = useState("");
  const [appearance, setAppearance] = useState<AppearanceState>(DEFAULT_APPEARANCE);
  const [windows, setWindows] = useState<DesktopWindow[]>(() => readDesktopWindows() ?? loadTerminalWindows());
  const [desktopMessage, setDesktopMessage] = useState("");
  const [appRequest, setAppRequest] = useState<DesktopAppRequest | null>(null);
  const desktopRef = useRef({ windows, distro: status?.wsl.defaultDistro }); desktopRef.current = { windows, distro: status?.wsl.defaultDistro };

  useEffect(() => {
    nextLayer.current = Math.max(nextLayer.current, ...windows.map(item => item.layer + 1));
    if (!status?.wsl.defaultDistro) return;
    const timer = window.setTimeout(() => {
      try { saveDesktopWindows(windows, status.wsl.defaultDistro); }
      catch { setDesktopMessage("Could not save the desktop layout. Window recovery may be unavailable after restarting."); }
    }, 300);
    return () => clearTimeout(timer);
  }, [windows, status?.wsl.defaultDistro]);
  useEffect(() => {
    const persist = () => { const current = desktopRef.current; if (current.distro) { try { saveDesktopWindows(current.windows, current.distro); } catch { /* The last committed desktop remains available. */ } } };
    window.addEventListener("beforeunload", persist); window.addEventListener("pagehide", persist);
    return () => { window.removeEventListener("beforeunload", persist); window.removeEventListener("pagehide", persist); };
  }, []);
  useEffect(() => {
    if (status?.wsl.defaultDistro) setWindows(current => current.some(item => !item.distro) ? current.map(item => item.distro ? item : { ...item, distro: status.wsl.defaultDistro! }) : current);
  }, [status?.wsl.defaultDistro]);
  useEffect(() => { if (!desktopMessage) return; const timer = window.setTimeout(() => setDesktopMessage(""), 9000); return () => clearTimeout(timer); }, [desktopMessage]);

  const updateTerminalSession = useCallback((id: string, sessionId: string, cwd?: string) => {
    setWindows(current => current.some(item => item.id === id && (item.terminalSessionId !== sessionId || item.terminalCwd !== cwd))
      ? current.map(item => item.id === id ? { ...item, terminalSessionId: sessionId, terminalCwd: cwd } : item) : current);
  }, []);
  const inDistro = (item: DesktopWindow) => !item.distro || item.distro === status?.wsl.defaultDistro;
  const newFeature = (surface: FeatureSurface, layer: number, index: number, path?: string) => ({ ...makeFeatureWindow(`${surface}-${crypto.randomUUID()}`, layer, index, surface, path), distro: status?.wsl.defaultDistro || undefined });
  function appendWindow(current: DesktopWindow[], item: DesktopWindow) {
    if (current.length >= MAX_WINDOWS) { setDesktopMessage("Window limit reached. Close a window before opening another."); return current; }
    return [...current, { ...item, distro: item.distro || status?.wsl.defaultDistro || undefined }];
  }

  const refresh = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      setStatus(await getStatus());
      setBridgeError("");
    } catch (error) {
      setBridgeError(error instanceof Error ? error.message : "Bridge unavailable");
    } finally {
      refreshing.current = false;
    }
  }, []);

  useEffect(() => () => pointerCleanup.current?.(), []);

  useEffect(() => {
    void refresh();
    const refreshWhenVisible = () => {
      if (!document.hidden) void refresh();
    };
    const timer = window.setInterval(refreshWhenVisible, 30_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    applyAppearanceVariables(DEFAULT_APPEARANCE);
    loadAppearance().then((loaded) => {
      if (!active) return;
      setAppearance(loaded);
      applyAppearanceVariables(loaded);
    });
    return () => { active = false; };
  }, []);

  const updateAppearance = useCallback((nextAppearance: AppearanceState) => {
    setAppearance(nextAppearance);
    applyAppearanceVariables(nextAppearance);
    saveAppearancePreference(nextAppearance);
  }, []);

  const focusWindow = useCallback((id: string) => {
    setWindows((current) => {
      const top = current.filter((item) => !item.minimized)
        .reduce<DesktopWindow | undefined>((highest, item) => !highest || item.layer > highest.layer ? item : highest, undefined);
      if (top?.id === id) return current;
      const layer = nextLayer.current++;
      return current.map((item) => item.id === id ? { ...item, minimized: false, layer } : item);
    });
  }, []);

  function openTab(nextTab: WorkspaceTab, forceNew = false) {
    const layer = nextLayer.current++;
    setWindows((current) => {
      const existing = forceNew
        ? undefined
        : [...current]
          .filter((item) => item.kind === "terminal" && inDistro(item))
          .sort((left, right) => right.layer - left.layer)[0];
      if (existing) {
        return current.map((item) => item.id === existing.id
          ? { ...item, tab: nextTab, minimized: false, layer }
          : item);
      }
      const terminalCount = current.filter((item) => item.kind === "terminal").length + 1;
      return appendWindow(current, makeTerminalWindow(
          `terminal-${crypto.randomUUID()}`,
          layer,
          terminalCount,
          nextTab
        ));
    });
  }

  function openSurface(nextSurface: FeatureSurface, forceNew = false) {
    if (nextSurface === "operations") { openOperations({}, forceNew); return; }
    if (nextSurface === "assistant") { openAssistant({}, forceNew); return; }
    if (nextSurface === "files") {
      openFileWindow(undefined, forceNew);
      return;
    }
    const layer = nextLayer.current++;
    setWindows((current) => {
      const existing = forceNew
        ? undefined
        : [...current]
          .filter((item) => item.kind === "feature" && item.surface === nextSurface && inDistro(item))
          .sort((left, right) => right.layer - left.layer)[0];
      if (existing) {
        return current.map((item) => item.id === existing.id
          ? { ...item, minimized: false, layer }
          : item);
      }
      return appendWindow(current, newFeature(nextSurface, layer, current.length));
    });
  }

  function openOperations(input: Omit<OperationRequest, "id"> = {}, forceNew = false) {
    const layer = nextLayer.current++;
    const operationRequest = { ...input, id: crypto.randomUUID() };
    setWindows(current => {
      const existing = !forceNew && current.find(item => item.surface === "operations" && inDistro(item));
      if (existing) return current.map(item => item.id === existing.id ? { ...item, ...(Object.keys(input).length ? { operationRequest } : {}), minimized: false, layer } : item);
      return appendWindow(current, { ...newFeature("operations", layer, current.length), operationRequest });
    });
  }

  function openComputerPreferences() {
    const layer = nextLayer.current++, computerSettingsRequest = { id: crypto.randomUUID(), section: "host" as const };
    setWindows(current => {
      const existing = [...current].filter(item => item.surface === "system").sort((left, right) => right.layer - left.layer)[0];
      if (existing) return current.map(item => item.id === existing.id ? { ...item, computerSettingsRequest, minimized: false, layer } : item);
      return appendWindow(current, { ...newFeature("system", layer, current.length), computerSettingsRequest });
    });
  }

  function openDesktopApp(id: DesktopAppId, path?: string) {
    const distro = status?.wsl.defaultDistro;
    if (!distro) { setDesktopMessage("Connect a WSL distribution first"); return; }
    const existing = windows.find(item => item.application?.app === id && item.distro === distro);
    if (existing?.application && !path) {
      focusWindow(existing.id);
      void activateNativeApplication(existing.application).catch(() => setDesktopMessage("The application session operation failed."));
      return;
    }
    if (!existing && windows.length >= MAX_WINDOWS) { setDesktopMessage("Window limit reached. Close a window before opening another."); return; }
    setAppRequest(current => current || { id, distro, path, key: crypto.randomUUID() });
  }

  const nativeActivations = useRef(new Map<string, number>());
  function showNativeApplication(session: NativeAppSession) {
    nativeActivations.current.set(session.id, session.activation || 0);
    const layer = nextLayer.current++;
    setWindows(current => {
      const existing = current.find(item => item.application?.id === session.id);
      if (existing) return current.map(item => item.id === existing.id ? { ...item, application: session, minimized: false, layer } : item);
      return appendWindow(current, { ...newFeature("application", layer, current.length), title: session.app === "firefox" ? "Firefox" : "VS Code", distro: session.distro, application: session });
    });
  }
  useEffect(() => {
    const distro = status?.wsl.defaultDistro;
    if (!distro) return;
    let active = true, pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const result = await getNativeApplications(distro);
        if (!active) return;
        const sessions = result.sessions || [];
        const updates = sessions.filter(session => !nativeActivations.current.has(session.id) || (session.activation || 0) > nativeActivations.current.get(session.id)!);
        for (const session of updates.sort((left, right) => (left.activation || 0) - (right.activation || 0))) showNativeApplication(session);
        const live = new Set(sessions.map(session => session.id));
        for (const id of nativeActivations.current.keys()) if (!live.has(id)) nativeActivations.current.delete(id);
      } catch { /* Existing application frames keep their own reconnect controls. */ }
      finally { pending = false; }
    };
    void refresh();
    const timer = window.setInterval(refresh, 3000);
    document.addEventListener("visibilitychange", refresh);
    return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [status?.wsl.defaultDistro]);

  function openAssistant(input: Omit<AssistantRequest, "id"> = {}, forceNew = false) {
    const layer = nextLayer.current++;
    setWindows(current => {
      // A project handoff must not replace an existing conversation, task, or draft.
      const existing = !forceNew && !input.cwd && !input.prompt && [...current].reverse().find(item => item.surface === "assistant" && inDistro(item));
      if (existing) return current.map(item => item.id === existing.id ? { ...item, minimized: false, layer } : item);
      return appendWindow(current, { ...newFeature("assistant", layer, current.length), assistantRequest: { ...input, id: crypto.randomUUID() } });
    });
  }

  function openFileWindow(path?: string, forceNew = false) {
    const layer = nextLayer.current++;
    setWindows((current) => {
      const existing = forceNew
        ? undefined
        : [...current]
          .filter((item) => item.kind === "feature" && item.surface === "files" && inDistro(item))
          .sort((left, right) => right.layer - left.layer)[0];
      if (existing) {
        return current.map((item) => item.id === existing.id
          ? { ...item, ...(path ? { path, title: "Files", fileView: "files" as const } : {}), minimized: false, layer }
          : item);
      }
      return appendWindow(current, newFeature("files", layer, current.length, path || "~"));
    });
  }

  const updateFileWindowLocation = useCallback((id: string, path: string, title: string, view?: "files" | "recent" | "starred") => {
    setWindows(current => {
      const source = current.find(item => item.id === id);
      if (!source) return current;
      // Canonical paths also deduplicate viewers opened through symlink aliases.
      const existing = source.surface === "viewer" && current.find(item => item.id !== id && item.surface === "viewer" && item.distro === source.distro && item.path === path);
      if (existing) return current.filter(item => item.id !== id).map(item => item.id === existing.id ? { ...item, minimized: false, layer: nextLayer.current++ } : item);
      if (source.path === path && source.title === title && (!view || source.fileView === view)) return current;
      return current.map(item => item.id === id ? { ...item, path, title, ...(view ? { fileView: view } : {}) } : item);
    });
  }, []);

  function previewFile(path: string) {
    const layer = nextLayer.current++;
    if (windows.some(item => item.surface === "viewer" && item.path === path && inDistro(item)) && status?.wsl.defaultDistro) touchRecentFile(status.wsl.defaultDistro, path);
    setWindows(current => {
      const existing = current.find(item => item.surface === "viewer" && item.path === path && inDistro(item));
      if (existing) return current.map(item => item.id === existing.id ? { ...item, minimized: false, layer } : item);
      const created = newFeature("viewer", layer, current.length, path);
      return appendWindow(current, { ...created, title: path.split("/").at(-1) || "File Preview" });
    });
  }

  function updateDirty(id: string, dirty: boolean) {
    setWindows(current => current.some(item => item.id === id && Boolean(item.dirty) !== dirty)
      ? current.map(item => item.id === id ? { ...item, dirty } : item) : current);
  }

  function reviewPlan(plan: TaskPlan) {
    const layer = nextLayer.current++;
    setWindows((current) => {
      const terminal = [...current]
        .filter((item) => item.kind === "terminal" && inDistro(item))
        .sort((left, right) => right.layer - left.layer)[0];
      if (terminal) {
        return current.map((item) => item.id === terminal.id
          ? {
            ...item,
            tab: "tasks",
            incomingPlan: plan,
            minimized: false,
            layer
          }
          : item);
      }
      const created = makeTerminalWindow(
        `terminal-${crypto.randomUUID()}`,
        layer,
        1,
        "tasks"
      );
      return appendWindow(current, { ...created, incomingPlan: plan });
    });
  }

  function runInTerminal(request: ShellRequest) {
    const layer = nextLayer.current++;
    setWindows((current) => {
      const created = makeTerminalWindow(
        `terminal-${crypto.randomUUID()}`,
        layer,
        1,
        "terminal"
      );
      return appendWindow(current, { ...created, incomingCommand: request });
    });
  }

  function attachTerminal(session: TerminalSession) {
    const layer = nextLayer.current++;
    setWindows(current => {
      const existing = current.find(item => item.kind === "terminal" && item.terminalSessionId === session.id);
      if (existing) return current.map(item => item.id === existing.id ? { ...item, tab: "terminal", minimized: false, layer } : item);
      const created = makeTerminalWindow(`terminal-${crypto.randomUUID()}`, layer, current.filter(item => item.kind === "terminal").length + 1, "terminal");
      return appendWindow(current, { ...created, title: session.title, terminalSessionId: session.id, terminalCwd: session.cwd, distro: session.distro });
    });
  }

  function setWindowTab(id: string, tab: WorkspaceTab) {
    setWindows((current) => current.map((item) => item.id === id ? { ...item, tab } : item));
  }

  function minimizeWindow(id: string) {
    setWindows((current) => current.map((item) => (
      item.id === id ? { ...item, minimized: true } : item
    )));
  }

  function toggleMaximizeWindow(id: string) {
    const layer = nextLayer.current++;
    setWindows((current) => current.map((item) => (
      item.id === id
        ? { ...item, maximized: !item.maximized, minimized: false, layer }
        : item
    )));
  }

  async function closeWindow(id: string) {
    const item = windows.find(item => item.id === id);
    if (item?.application) {
      try { await closeNativeApplication(item.application); setDesktopMessage("Close requested. Complete any save or confirmation dialog inside the application."); }
      catch (error) { setDesktopMessage(error instanceof Error ? error.message : "The application session operation failed."); }
      return;
    }
    if (item?.dirty) {
      if (!window.confirm(t("Close this file? A local recovery draft will be kept; the Linux file will not be changed."))) return;
      if (!item.distro || !item.path) return;
      try { await flushDraft(item.distro, item.path); }
      catch { setDesktopMessage("Could not save the recovery draft. Keep this window open and save to Linux."); return; }
    }
    setWindows((current) => current.filter((item) => item.id !== id));
  }

  function saveLayout(name: string) {
    if (!status?.wsl.defaultDistro) throw new Error("Connect a WSL distribution first");
    saveWorkspace(name, windows, status.wsl.defaultDistro);
  }
  function restoreLayout(layout: SavedWorkspace) {
    if (layout.distro !== status?.wsl.defaultDistro) { setDesktopMessage("This workspace belongs to another distribution. Switch the active distribution before restoring it."); return; }
    setWindows(current => mergeWorkspaceWindows(current, layout.windows, { width: window.innerWidth, height: window.innerHeight, distro: status.wsl.defaultDistro }));
    setDesktopMessage("Workspace restored; existing work was kept open");
  }

  function minimizeAllWindows() {
    setWindows((current) => current.map((item) => ({
      ...item,
      minimized: true
    })));
  }

  function startWindowDrag(id: string, event: ReactPointerEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    const item = windows.find((candidate) => candidate.id === id);
    if (
      !item
      || event.button !== 0
      || item.maximized
      || window.innerWidth <= 760
      || target.closest("button, input, textarea")
    ) return;

    event.preventDefault();
    event.stopPropagation();
    pointerCleanup.current?.();
    focusWindow(id);
    const element = event.currentTarget.closest<HTMLElement>(".app-window");
    if (!element) return;
    setInteracting(true);
    element.style.willChange = "transform";
    const startPointerX = event.clientX;
    const startPointerY = event.clientY;
    const startX = item.x;
    const startY = item.y;

    let x = startX;
    let y = startY;
    const handleMove = (moveEvent: PointerEvent) => {
      const maxX = Math.max(0, window.innerWidth - 180);
      const maxY = Math.max(44, window.innerHeight - 72);
      x = Math.min(maxX, Math.max(0, startX + moveEvent.clientX - startPointerX));
      y = Math.min(maxY, Math.max(44, startY + moveEvent.clientY - startPointerY));
      element.style.transform = `translate3d(${x - startX}px, ${y - startY}px, 0)`;
    };

    const handleUp = () => {
      // Commit geometry once; pointer movement never re-renders the desktop.
      element.style.setProperty("--window-x", `${x}px`);
      element.style.setProperty("--window-y", `${y}px`);
      element.style.removeProperty("transform");
      element.style.removeProperty("will-change");
      setWindows((current) => current.map((candidate) => candidate.id === id ? { ...candidate, x, y } : candidate));
      setInteracting(false);
      pointerCleanup.current = null;
    };

    pointerCleanup.current = followPointer(event.pointerId, element, handleMove, handleUp);
  }

  function startWindowResize(
    id: string,
    direction: ResizeDirection,
    event: ReactPointerEvent<HTMLElement>
  ) {
    const item = windows.find((candidate) => candidate.id === id);
    if (!item || event.button !== 0 || item.maximized || window.innerWidth <= 760) return;

    event.preventDefault();
    event.stopPropagation();
    pointerCleanup.current?.();
    focusWindow(id);
    const element = event.currentTarget.closest<HTMLElement>(".app-window");
    if (!element) return;
    setInteracting(true);
    document.body.classList.add("resizing-window");
    document.body.dataset.resizeDirection = direction;

    const startPointerX = event.clientX;
    const startPointerY = event.clientY;
    const startX = item.x;
    const startY = item.y;
    const startWidth = item.width;
    const startHeight = item.height;
    const horizontalMinimum = item.kind === "feature" && item.surface === "files" ? 680 : 560;
    const verticalMinimum = item.kind === "terminal" ? 440 : 400;
    const minWidth = Math.min(horizontalMinimum, window.innerWidth - 24);
    const minHeight = Math.min(verticalMinimum, window.innerHeight - 56);
    const movesNorth = direction.includes("north");
    const movesSouth = direction.includes("south");
    const movesWest = direction.includes("west");
    const movesEast = direction.includes("east");

    let nextGeometry = { x: startX, y: startY, width: startWidth, height: startHeight };
    const handleMove = (moveEvent: PointerEvent) => {
      const deltaX = moveEvent.clientX - startPointerX;
      const deltaY = moveEvent.clientY - startPointerY;
      let x = startX;
      let y = startY;
      let width = startWidth;
      let height = startHeight;

      if (movesEast) {
        width = Math.min(
          window.innerWidth - startX,
          Math.max(minWidth, startWidth + deltaX)
        );
      }
      if (movesSouth) {
        height = Math.min(
          window.innerHeight - startY,
          Math.max(minHeight, startHeight + deltaY)
        );
      }
      if (movesWest) {
        x = Math.min(
          startX + startWidth - minWidth,
          Math.max(0, startX + deltaX)
        );
        width = startWidth + startX - x;
      }
      if (movesNorth) {
        y = Math.min(
          startY + startHeight - minHeight,
          Math.max(44, startY + deltaY)
        );
        height = startHeight + startY - y;
      }

      nextGeometry = { x, y, width, height };
      element.style.setProperty("--window-x", `${x}px`);
      element.style.setProperty("--window-y", `${y}px`);
      element.style.setProperty("--window-width", `${width}px`);
      element.style.setProperty("--window-height", `${height}px`);
    };

    const handleUp = () => {
      document.body.classList.remove("resizing-window");
      delete document.body.dataset.resizeDirection;
      setWindows((current) => current.map((candidate) => candidate.id === id ? { ...candidate, ...nextGeometry } : candidate));
      setInteracting(false);
      pointerCleanup.current = null;
    };

    pointerCleanup.current = followPointer(event.pointerId, element, handleMove, handleUp);
  }

  const visibleWindows = windows.filter((item) => !item.minimized);
  const activeWindow = [...visibleWindows].sort((left, right) => right.layer - left.layer)[0]
    ?? [...windows].sort((left, right) => right.layer - left.layer)[0];
  const activeTarget = activeWindow?.kind === "feature"
    ? activeWindow.application?.app ?? activeWindow.surface ?? "files"
    : activeWindow?.tab ?? "terminal";
  const summaries: WindowSummary[] = [...windows]
    .sort((left, right) => right.layer - left.layer)
    .map((item) => ({
      id: item.id,
      title: windowTitle(item.title, item.kind, item.surface),
      kind: item.kind,
      target: item.kind === "feature" ? item.surface ?? "files" : item.tab ?? "terminal",
      minimized: item.minimized,
      active: item.id === activeWindow?.id,
      applicationId: item.application?.app
    }));

  function windowStyle(item: DesktopWindow) {
    return {
      "--window-x": `${item.x}px`,
      "--window-y": `${item.y}px`,
      "--window-width": `${item.width}px`,
      "--window-height": `${item.height}px`,
      zIndex: item.layer
    } as CSSProperties;
  }

  return (
    <div className={window.solaraDesktop?.isDesktop ? "desktop native-desktop" : "desktop"} data-language={language}>
      <WallpaperSurface
        className="wallpaper"
        source={appearance.wallpaperSource}
        poster={appearance.wallpaperPoster}
        type={appearance.wallpaperType}
        fit={appearance.fit}
        motionEnabled={appearance.motionEnabled}
        suspended={interacting || visibleWindows.some((item) => item.maximized)}
      />
      <div className="desktop-vignette" />
      <TopBar
        status={status}
        windows={summaries}
        onOpenTab={openTab}
        onNewTerminal={() => openTab("terminal", true)}
        onOpenSurface={openSurface}
        onOpenComputerSettings={openComputerPreferences}
        onOpenDesktopApp={openDesktopApp}
        onFocusWindow={focusWindow}
        onShowDesktop={minimizeAllWindows}
        onRefresh={refresh}
        onSaveWorkspace={saveLayout}
        onRestoreWorkspace={restoreLayout}
      />
      <DesktopShortcuts key={status?.wsl.defaultDistro || "offline"} distro={status?.wsl.defaultDistro} enabled={!visibleWindows.some(item => item.maximized)} onOpenTab={openTab} onOpenSurface={openSurface} onOpenFiles={openFileWindow} onOpenDesktopApp={openDesktopApp} onPreviewFile={previewFile} />
      {windows.map((item) => item.kind === "terminal" ? (
        <TerminalWindow
          key={item.id}
          windowId={item.id}
          initialSessionId={item.terminalSessionId}
          initialCwd={item.terminalCwd}
          expectedDistro={item.distro}
          onSessionId={(sessionId, cwd) => updateTerminalSession(item.id, sessionId, cwd)}
          onActivity={() => openSurface("activity")}
          onOpenOperations={openOperations}
          onOpenAssistant={openAssistant}
          tab={item.tab ?? "terminal"}
          setTab={(tab) => setWindowTab(item.id, tab)}
          status={status}
          incomingPlan={item.incomingPlan ?? null}
          incomingCommand={item.incomingCommand ?? null}
          minimized={item.minimized}
          maximized={item.maximized}
          focused={item.id === activeWindow?.id}
          style={windowStyle(item)}
          title={item.title}
          onFocus={() => focusWindow(item.id)}
          onDragStart={(event) => startWindowDrag(item.id, event)}
          onMinimize={() => minimizeWindow(item.id)}
          onToggleMaximize={() => toggleMaximizeWindow(item.id)}
          onResizeStart={(direction, event) => startWindowResize(item.id, direction, event)}
          onClose={() => void closeWindow(item.id)}
        />
      ) : item.application ? (
        <Suspense key={item.id} fallback={null}><NativeApplicationWindow
          session={item.application} minimized={item.minimized} maximized={item.maximized} focused={item.id === activeWindow?.id}
          enabled={item.distro === status?.wsl.defaultDistro} style={windowStyle(item)}
          onFocus={() => focusWindow(item.id)} onDragStart={event => startWindowDrag(item.id, event)}
          onMinimize={() => minimizeWindow(item.id)} onToggleMaximize={() => toggleMaximizeWindow(item.id)}
          onResizeStart={(direction, event) => startWindowResize(item.id, direction, event)} onClose={() => void closeWindow(item.id)}
          onExited={() => setWindows(current => current.filter(value => value.id !== item.id))}
          onOpenBrowser={() => openDesktopApp("firefox")}
        /></Suspense>
      ) : (
        <FeatureWindow
          key={item.id}
          surface={item.surface ?? "files"}
          status={status}
          minimized={item.minimized}
          maximized={item.maximized}
          focused={item.id === activeWindow?.id}
          style={windowStyle(item)}
          onFocus={() => focusWindow(item.id)}
          onDragStart={(event) => startWindowDrag(item.id, event)}
          onMinimize={() => minimizeWindow(item.id)}
          onToggleMaximize={() => toggleMaximizeWindow(item.id)}
          onResizeStart={(direction, event) => startWindowResize(item.id, direction, event)}
          onClose={() => void closeWindow(item.id)}
          onPlan={reviewPlan}
          onCommand={runInTerminal}
          initialPath={item.path}
          initialView={item.fileView}
          expectedDistro={item.distro}
          onOpenFileWindow={(path) => openFileWindow(path, true)}
          onPreviewFile={previewFile}
          onDirtyChange={dirty => updateDirty(item.id, dirty)}
          onLocationChange={(path, title, view) => updateFileWindowLocation(item.id, path, title, view)}
          appearance={appearance}
          onAppearanceChange={updateAppearance}
          onAttachTerminal={attachTerminal}
          operationRequest={item.operationRequest}
          assistantRequest={item.assistantRequest}
          computerSettingsRequest={item.computerSettingsRequest}
          onOpenAssistant={openAssistant}
          onOpenOperations={openOperations}
          onOpenSurface={openSurface}
          onOpenDesktopApp={openDesktopApp}
        />
      ))}
      <SystemRail
        status={status}
        appearance={appearance}
        onRefresh={refresh}
        onOpenSurface={openSurface}
        onOpenOperations={openOperations}
      />
      <Dock active={activeTarget} windows={summaries} onFocusWindow={focusWindow} onOpenTab={openTab} onOpenSurface={openSurface} onOpenFiles={openFileWindow} onOpenDesktopApp={openDesktopApp} />
      {appRequest && <Suspense fallback={null}><DesktopAppLauncher key={appRequest.key} request={appRequest} onClose={() => setAppRequest(null)} onOpened={setDesktopMessage} onReady={showNativeApplication} /></Suspense>}
      {desktopMessage && <div className="desktop-message" role="status">{t(desktopMessage)}<button onClick={() => setDesktopMessage("")}>{t("Close")}</button></div>}
      {bridgeError && (
        <div className="bridge-toast">
          <strong>{t("Local bridge offline")}</strong>
          <span>{window.solaraDesktop?.isDesktop ? t("The connection service stopped. Exit Solara from the tray and reopen it.") : <>{t("Run")}<code>npm run api</code>{t("to connect system status and commands.")}</>}</span>
        </div>
      )}
    </div>
  );
}
