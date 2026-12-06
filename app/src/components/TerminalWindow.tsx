import { knownMessage, t, windowTitle } from "../lib/i18n";
import { SystemMessage } from "./SystemMessage";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import type { AssistantRequest, ComposerMode, OperationRequest, OperationTool, ShellRequest, StatusPayload, TaskPlan, TerminalSession, WorkspaceTab } from "../types";
import { operationTools } from "../lib/operations";
import { sendTerminalInput, startBackgroundJob } from "../lib/api";
import { Icon } from "./Icon";
import { TaskDrawer } from "./TaskDrawer";
import { WindowResizeHandles } from "./WindowResizeHandles";
import type { ResizeDirection } from "./WindowResizeHandles";
const PtyTerminal = lazy(() => import("./PtyTerminal").then(module => ({ default: module.PtyTerminal })));

const guideActions = operationTools;

export function TerminalWindow({
  windowId,
  initialSessionId,
  initialCwd,
  expectedDistro,
  onSessionId,
  onActivity,
  onOpenOperations,
  onOpenAssistant,
  tab,
  setTab,
  status,
  incomingPlan,
  incomingCommand,
  minimized,
  maximized,
  focused,
  style,
  title,
  onFocus,
  onDragStart,
  onMinimize,
  onToggleMaximize,
  onResizeStart,
  onClose
}: {
  windowId: string;
  initialSessionId?: string;
  initialCwd?: string;
  expectedDistro?: string;
  onSessionId: (id: string, cwd?: string) => void;
  onActivity: () => void;
  onOpenOperations: (request?: Omit<OperationRequest, "id">) => void;
  onOpenAssistant: (request?: Omit<AssistantRequest, "id">) => void;
  tab: WorkspaceTab;
  setTab: (tab: WorkspaceTab) => void;
  status: StatusPayload | null;
  incomingPlan: TaskPlan | null;
  incomingCommand: ShellRequest | null;
  minimized: boolean;
  maximized: boolean;
  focused: boolean;
  style: CSSProperties;
  title: string;
  onFocus: () => void;
  onDragStart: (event: ReactPointerEvent<HTMLElement>) => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onResizeStart: (direction: ResizeDirection, event: ReactPointerEvent<HTMLElement>) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<ComposerMode>("shell");
  const [input, setInput] = useState("");
  const [session, setSession] = useState<TerminalSession | null>(null);
  const [message, setMessage] = useState("");
  const [plan, setPlan] = useState<TaskPlan | null>(null);
  const [running, setRunning] = useState(false);
  const handledPlan = useRef("");
  const handledCommand = useRef("");
  const cwdAtMount = useRef(initialCwd);
  const blocked = Boolean(expectedDistro && status?.wsl.defaultDistro !== expectedDistro);

  const workingDirectory = session?.cwd || cwdAtMount.current || status?.wsl.home || "~";
  const displayDirectory = workingDirectory && status?.wsl.home
    ? workingDirectory.replace(status.wsl.home, "~")
    : workingDirectory || "~";
  const placeholder = mode === "ai" ? "Describe what you want to accomplish..."
    : mode === "guided" ? "搜索固定操作，例如：端口、服务、磁盘、项目" : "Type a Linux command...";

  useEffect(() => { if (session?.id) onSessionId(session.id, session.cwd); }, [session?.id, session?.cwd, onSessionId]);

  async function execute(command: string, requestedCwd?: string) {
    setTab("terminal");
    setPlan(null);
    if (!session || session.state !== "running") { setMessage("Connect a terminal session before running a command."); return false; }
    const quote = (text: string) => `'${text.replaceAll("'", `'"'"'`)}'`;
    const input = requestedCwd ? `cd -- ${quote(requestedCwd)} && eval ${quote(command)}` : command;
    setMessage("");
    setRunning(true);
    try {
      await sendTerminalInput(session.id, session.distro, `${input}\r`, "utf8", true);
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Command failed");
      return false;
    } finally {
      setRunning(false);
    }
  }

  useEffect(() => {
    if (!incomingPlan || handledPlan.current === incomingPlan.id) return;
    handledPlan.current = incomingPlan.id;
    setPlan(incomingPlan);
    setTab("tasks");
  }, [incomingPlan, setTab]);

  useEffect(() => {
    if (!incomingCommand || handledCommand.current === incomingCommand.id || session?.state !== "running") return;
    handledCommand.current = incomingCommand.id;
    void execute(incomingCommand.command, incomingCommand.cwd);
  }, [incomingCommand, session?.id, session?.state]);

  async function background() {
    if (!input.trim() || running || !status?.wsl.defaultDistro) return;
    setRunning(true);
    setMessage("");
    try {
      await startBackgroundJob({ distro: status.wsl.defaultDistro, cwd: workingDirectory, command: input.trim() });
      setInput("");
      onActivity();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to start task"); }
    finally { setRunning(false); }
  }

  async function submit() {
    const value = input.trim();
    if (!value || running) return;
    if (mode === "shell") {
      if (await execute(value)) setInput(current => current.trim() === value ? "" : current);
      return;
    }
    setInput("");
    if (mode === "guided") { onOpenOperations({ query: value, cwd: workingDirectory }); return; }
    onOpenAssistant({ cwd: workingDirectory, prompt: value });
  }

  function chooseGuide(action: OperationTool) {
    onOpenOperations({ tool: action, cwd: workingDirectory });
  }

  return (
    <section
      className={`terminal-window app-window ${minimized ? "minimized" : ""} ${maximized ? "maximized" : ""} ${focused ? "focused" : ""}`}
      style={style}
      aria-label={windowTitle(title, "terminal")}
      aria-hidden={minimized}
      onPointerDown={onFocus}
    >
      <div
        className="window-titlebar window-drag-handle"
        onPointerDown={onDragStart}
        onDoubleClick={(event) => {
          if (!(event.target as HTMLElement).closest("button")) onToggleMaximize();
        }}
      >
        <div><span className="window-app-icon"><Icon name="terminal" /></span><strong>{windowTitle(title, "terminal")}</strong></div>
        <div className="window-controls">
          <button aria-label={t("Minimize")} onClick={onMinimize}><Icon name="minimize" /></button>
          <button
            aria-label={maximized ? t("Restore window") : t("Maximize to full workspace")}
            title={maximized ? t("Restore window") : t("Maximize to full workspace")}
            onClick={onToggleMaximize}
          >
            <Icon name={maximized ? "windows" : "maximize"} />
          </button>
          <button aria-label={t("Close")} title={t("Close window; keep this shell running")} onClick={onClose}><Icon name="close" /></button>
        </div>
      </div>
      <nav className="workspace-tabs">
        <button className={tab === "terminal" ? "active" : ""} onClick={() => setTab("terminal")}><Icon name="terminal" />{t("Terminal")}</button>
        <button className={tab === "guide" ? "active" : ""} onClick={() => setTab("guide")}><Icon name="book" />{t("Common operations")}</button>
        <button className={tab === "tasks" ? "active" : ""} onClick={() => setTab("tasks")}><Icon name="shield" />{t("Command approval")}</button>
      </nav>
      {blocked ? <div className="feature-state"><Icon name="shield" /><span>{t("This window belongs to {0}. The active distribution is {1}; no Linux operations were started.", { 0: expectedDistro, 1: status?.wsl.defaultDistro || t("No distribution") })}</span></div> : <><div className="workspace-body">
        <section className={`workspace-content ${plan && tab === "tasks" ? "with-drawer" : ""}`}>
          <div className={`terminal-pane ${tab !== "terminal" ? "is-hidden" : ""}`}>
            <div className="terminal-tools">
              <span title={workingDirectory}>{displayDirectory}</span>
              <button disabled={session?.state !== "running"} onClick={() => {
                if (session) void sendTerminalInput(session.id, session.distro, "\x03").catch(error => setMessage(error.message));
              }}>Ctrl+C</button>
              <button onClick={onActivity}><Icon name="cpu" />{t("Activity")}</button>
            </div>
            {message ? <div className="terminal-notice" role="status"><SystemMessage text={message} /></div> : null}
            <Suspense fallback={<div className="feature-state">{t("Loading terminal...")}</div>}>
              <PtyTerminal windowId={windowId} initialSessionId={initialSessionId} distro={status?.wsl.defaultDistro || null}
                initialCwd={cwdAtMount.current || status?.wsl.home} title={title} active={tab === "terminal" && !minimized} onSession={setSession} />
            </Suspense>
          </div>
          {tab === "guide" ? (
            <div className="guide-view">
              <div className="view-intro">
                <span><Icon name="book" /></span>
                <div><h2>{t("Common operations")}</h2><p>{t("Open a graphical tool, select parameters and inspect the result without entering commands.")}</p></div>
              </div>
              <div className="guide-list">
                {guideActions.map((action) => (
                  <button key={action.id} onClick={() => chooseGuide(action.id)}>
                    <span><Icon name={action.icon} /></span>
                    <div><strong>{t(action.title)}</strong><small>{t(action.description)}</small></div>
                    <Icon name="chevron" />
                  </button>
                ))}
              </div>
            </div>
          ) : tab === "tasks" ? (
            <div className="empty-tasks">
              <span><Icon name="spark" /></span>
              <h2>{plan ? t("Review before running") : t("No task awaiting approval")}</h2>
              <p>{plan ? t("Approved commands run in your persistent Linux terminal.") : t("Manual approval for advanced commands. Open Codex Assistant for natural-language tasks.")}</p>
              {!plan ? <button onClick={() => onOpenAssistant({ cwd: workingDirectory })}>{t("Open Codex Assistant")}</button> : null}
            </div>
          ) : null}
        </section>
        {plan && tab === "tasks" && <TaskDrawer plan={plan} onRun={execute} onCancel={() => setPlan(null)} />}
      </div>
      <div className="composer">
        <div className="composer-field">
          <span className="composer-label">{mode === "shell" ? t("Command") : mode === "guided" ? t("Find an action") : t("Ask AI")}</span>
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && void submit()}
            placeholder={t(placeholder)}
            aria-label={t(placeholder)}
          />
        </div>
        <div className="mode-switcher">
          <button className={mode === "shell" ? "active" : ""} onClick={() => setMode("shell")}><Icon name="terminal" />{t("Shell")}</button>
          <button className={mode === "guided" ? "active" : ""} onClick={() => setMode("guided")}><Icon name="list" />{t("Operation search")}</button>
          <button className={mode === "ai" ? "active" : ""} onClick={() => setMode("ai")}><Icon name="spark" />{t("Ask AI")}</button>
        </div>
        {mode === "shell" ? <button className="composer-background" onClick={() => void background()} disabled={running || !input.trim()}
          aria-label={t("Run as background task")} title={t("Run in a separate login shell. Include any environment activation in the command.")}><Icon name="play" /></button> : null}
        <button className="send-button" onClick={() => void submit()} disabled={running} aria-label={t("Submit")}><Icon name="send" /></button>
      </div>
      </>}
      <footer className="window-statusbar">
        <span><Icon name="box" />{t("WSL Status")}<strong className={status?.wsl.installed ? "ok" : "warning"}>{status ? knownMessage(status.wsl.status) || t(status.wsl.installed ? "Running" : "Unavailable") : t("Checking...")}</strong></span>
        <span><Icon name="cpu" />{t("CPU")}{t("{0} cores", { 0: status?.system.cpuCores ?? 0 })}</span>
        <span><Icon name="memory" />{t("RAM")}{status?.system.memoryPercent ?? 0}%</span>
        <span title={t("Closing this window detaches it; end sessions in Activity Monitor")}><Icon name="shield" />{t("Persistent shell")}</span>
      </footer>
      <WindowResizeHandles disabled={maximized} onResizeStart={onResizeStart} />
    </section>
  );
}
