import { getLocale, t, windowTitle } from "../lib/i18n";
import { SystemMessage } from "./SystemMessage";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivitySnapshot, BackgroundJob, LinuxProcess, StatusPayload, TerminalSession } from "../types";
import { endTerminal, getActivity, getJobLog, signalJob, signalProcess, startBackgroundJob } from "../lib/api";
import { Icon } from "./Icon";

type Confirmation = { kind: "job"; item: BackgroundJob; signal: "TERM" | "KILL" }
  | { kind: "process"; item: LinuxProcess; signal: "TERM" | "KILL" }
  | { kind: "session"; item: TerminalSession };
const isRunning = (job: BackgroundJob) => job.state === "starting" || job.state === "running";
const memory = (value: number) => value > 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(1)} GB` : `${(value / 1024 ** 2).toFixed(1)} MB`;
const elapsed = (seconds: number) => seconds >= 3600 ? t("{0}h {1}m", { 0: Math.floor(seconds / 3600), 1: Math.floor(seconds % 3600 / 60) })
  : seconds >= 60 ? t("{0}m {1}s", { 0: Math.floor(seconds / 60), 1: Math.floor(seconds % 60) }) : t("{0}s", { 0: Math.floor(seconds) });

export function ActivityMonitor({ status, visible, refreshToken, onAttachTerminal }: {
  status: StatusPayload | null;
  visible: boolean;
  refreshToken: number;
  onAttachTerminal: (session: TerminalSession) => void;
}) {
  const distro = status?.wsl.defaultDistro || "";
  const [tab, setTab] = useState<"jobs" | "processes" | "sessions">("jobs");
  const [snapshot, setSnapshot] = useState<ActivitySnapshot | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [log, setLog] = useState("");
  const [logState, setLogState] = useState("Waiting for output...");
  const [logError, setLogError] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("cpu");
  const [form, setForm] = useState(false);
  const [command, setCommand] = useState("");
  const [title, setTitle] = useState("");
  const [cwd, setCwd] = useState(status?.wsl.home || "~");
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const mounted = useRef(true);
  const loading = useRef(false);
  const logElement = useRef<HTMLPreElement>(null);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setActionError(""); }, [form, confirmation]);
  const refresh = useCallback(async () => {
    if (!distro || loading.current) return;
    loading.current = true;
    try {
      const value = await getActivity(distro);
      if (mounted.current) {
        setSnapshot(value);
        setError("");
        setSelectedId(current => current || value.jobs[0]?.id || "");
      }
    } catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : "Unable to read activity"); }
    finally { loading.current = false; }
  }, [distro]);

  useEffect(() => {
    if (!visible) return;
    const read = () => { if (!document.hidden) void refresh(); };
    read();
    const timer = window.setInterval(read, 3000);
    document.addEventListener("visibilitychange", read);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", read); };
  }, [refresh, refreshToken, visible]);

  useEffect(() => {
    if (!selectedId || !distro || tab !== "jobs" || !visible) return;
    let active = true;
    let inFlight = false;
    setLog(""); setLogError(""); setLogState("Waiting for output...");
    const read = async () => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const value = await getJobLog(selectedId, distro);
        if (active) {
          const element = logElement.current;
          const atBottom = !element || element.scrollHeight - element.scrollTop - element.clientHeight < 40;
          setLog(value.text); setLogError(""); setLogState(isRunning(value.job) ? "Waiting for output..." : "No output was written.");
          if (atBottom) requestAnimationFrame(() => { if (element) element.scrollTop = element.scrollHeight; });
        }
      } catch (reason) { if (active) setLogError(reason instanceof Error ? reason.message : "Unable to read log"); }
      finally { inFlight = false; }
    };
    void read();
    const timer = window.setInterval(() => void read(), 2000);
    return () => { active = false; clearInterval(timer); };
  }, [selectedId, distro, tab, visible]);

  async function start() {
    if (!command.trim() || !distro) return;
    setBusy(true);
    setActionError("");
    try {
      const job = await startBackgroundJob({ command, cwd, title, distro });
      if (!mounted.current) return;
      setSelectedId(job.id); setForm(false); setCommand(""); setTitle(""); setTab("jobs");
      await refresh();
    } catch (reason) { setActionError(reason instanceof Error ? reason.message : "Unable to start task"); }
    finally { setBusy(false); }
  }

  async function confirm() {
    if (!confirmation || !distro) return;
    setBusy(true);
    try {
      if (confirmation.kind === "job") await signalJob(confirmation.item.id, distro, confirmation.signal);
      else if (confirmation.kind === "session") await endTerminal(confirmation.item.id, distro);
      else await signalProcess(confirmation.item.pid, confirmation.item.identity, distro, confirmation.signal);
      setConfirmation(null);
      await refresh();
    } catch (reason) { setActionError(reason instanceof Error ? reason.message : "Operation failed"); }
    finally { setBusy(false); }
  }

  const selected = snapshot?.jobs.find(job => job.id === selectedId);
  const processes = (snapshot?.processes || []).filter(item => `${item.pid} ${item.name} ${item.command}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => sort === "memory" ? b.memoryBytes - a.memoryBytes : b.cpuPercent - a.cpuPercent);
  return <div className="activity-monitor">
    <div className="activity-toolbar">
      <nav aria-label={t("Activity sections")}>
        <button className={tab === "jobs" ? "active" : ""} onClick={() => setTab("jobs")}>{t("Background Tasks")}<small>{snapshot?.jobs.filter(isRunning).length || 0}</small></button>
        <button className={tab === "processes" ? "active" : ""} onClick={() => setTab("processes")}>{t("Processes")}</button>
        <button className={tab === "sessions" ? "active" : ""} onClick={() => setTab("sessions")}>{t("Sessions")}<small>{snapshot?.sessions.filter(item => item.state === "running").length || 0}</small></button>
      </nav>
      <button className="activity-new" onClick={() => { setForm(true); setTab("jobs"); }}><Icon name="plus" />{t("New task")}</button>
    </div>
    {error ? <div className="activity-error" role="alert"><SystemMessage text={error} /><button onClick={() => void refresh()}>{t("Retry")}</button></div> : null}
    {!distro ? <div className="feature-state">{t("Connect a WSL distribution to manage activity.")}</div> : null}
    {tab === "jobs" && distro ? <div className="activity-jobs">
      <aside className="job-list" aria-label={t("Background task list")}>
        {snapshot?.jobs.map(job => <button key={job.id} className={selectedId === job.id ? "selected" : ""} onClick={() => setSelectedId(job.id)}>
          <span className={`activity-dot ${job.state}`} /><span><strong>{job.title}</strong><small>{t(job.state)} / {new Date(job.createdAt).toLocaleTimeString(getLocale())}</small></span>
        </button>)}
        {snapshot && !snapshot.jobs.length ? <div className="activity-empty"><Icon name="play" /><strong>{t("No background tasks")}</strong><p>{t("Start a script or development server. It keeps running after you close this page.")}</p></div> : null}
        {!snapshot && !error ? <p className="activity-loading">{t("Reading Linux activity...")}</p> : null}
      </aside>
      <section className="job-details">
        {selected ? <>
          <header><div><strong>{selected.title}</strong><small>{t(selected.state)}{selected.pid ? t(" / PID {0}", { 0: selected.pid }) : ""}{selected.exitCode !== null ? t(" / Exit {0}", { 0: selected.exitCode }) : ""}</small></div>
            <div className="activity-actions">{isRunning(selected) ? <>
              <button onClick={() => setConfirmation({ kind: "job", item: selected, signal: "TERM" })}>{t("Stop task")}</button>
              <button className="danger" onClick={() => setConfirmation({ kind: "job", item: selected, signal: "KILL" })}>{t("Force stop")}</button>
            </> : <button onClick={() => { setCommand(selected.command); setCwd(selected.cwd); setTitle(selected.title); setForm(true); }}>{t("Run again...")}</button>}</div>
          </header>
          <div className="job-command"><span>{selected.cwd}</span><code>{selected.command}</code></div>
          <pre className="job-log" aria-label={t("Task output")} ref={logElement} data-i18n-content={log ? "raw" : undefined}>{logError ? <SystemMessage text={logError} /> : log || t(logState)}</pre>
          <footer>{selected.logTrimmed ? t("Older output was trimmed.") : ""}{" "}{t("Showing the latest 128 KB. Logs are stored in Linux; no two-minute limit.")}</footer>
        </> : <div className="activity-empty"><Icon name="terminal" /><strong>{t("Your work, in the background")}</strong><p>{t("Select a task to see its output and exit status.")}</p></div>}
      </section>
    </div> : null}
    {tab === "processes" ? <div className="process-panel">
      <div className="process-filters"><input placeholder={t("Filter processes...")} aria-label={t("Filter processes")} value={query} onChange={event => setQuery(event.target.value)} />
        <label>{t("Sort")}<select value={sort} onChange={event => setSort(event.target.value)}><option value="cpu">{t("CPU")}</option><option value="memory">{t("Memory")}</option></select></label>
        <span>{t("Current Linux user only")}</span></div>
      <div className="process-table-wrap"><table className="process-table"><thead><tr><th>{t("Process / command")}</th><th>{t("PID")}</th><th>{t("CPU")}</th><th>{t("Memory")}</th><th>{t("Age")}</th><th>{t("Actions")}</th></tr></thead><tbody>
        {processes.map(process => <tr key={`${process.pid}-${process.identity}`}><td><strong>{process.name}</strong><small title={process.command}>{process.command}</small></td><td>{process.pid}</td><td>{process.cpuPercent.toFixed(1)}%</td><td>{memory(process.memoryBytes)}</td><td>{elapsed(process.elapsedSeconds)}</td><td><div className="activity-actions">
          <button disabled={process.pid <= 1 || process.state === "Z"} onClick={() => setConfirmation({ kind: "process", item: process, signal: "TERM" })}>{t("End")}</button>
          <button className="danger" disabled={process.pid <= 1 || process.state === "Z"} onClick={() => setConfirmation({ kind: "process", item: process, signal: "KILL" })}>{t("Kill")}</button>
        </div></td></tr>)}
      </tbody></table></div>
    </div> : null}
    {tab === "sessions" ? <div className="session-list">
      <p>{t("Closing a terminal window detaches its view. Reopen it here, or explicitly end the shell. Sessions last while the bridge is running.")}</p>
      {snapshot?.sessions.map(session => <article key={session.id}><span className="session-icon"><Icon name="terminal" /></span><div><strong>{windowTitle(session.title, "terminal")}</strong><small>{t(session.state)} / {session.distro}{session.pid ? t(" / PID {0}", { 0: session.pid }) : ""}</small><code>{session.cwd}</code></div>
        <div className="activity-actions"><button onClick={() => onAttachTerminal(session)}>{t("Open terminal")}</button><button className="danger" disabled={session.state !== "running"} onClick={() => setConfirmation({ kind: "session", item: session })}>{t("End session")}</button></div>
      </article>)}
      {snapshot && !snapshot.sessions.length ? <div className="activity-empty">{t("No terminal sessions yet.")}</div> : null}
    </div> : null}
    <div className="activity-status">{snapshot ? t("{0} / {1} user processes / refreshes every 3 seconds", { 0: snapshot.distro, 1: snapshot.processes.length }) : t("Waiting for the local bridge")}</div>
    {form ? <div className="activity-dialog-backdrop"><form className="activity-dialog" aria-label={t("New background task")} onSubmit={event => { event.preventDefault(); void start(); }}>
      <header><Icon name="play" /><h3>{t("New background task")}</h3></header>
      <label>{t("Task name")}<input value={title} onChange={event => setTitle(event.target.value)} placeholder={t("Optional name")} maxLength={100} /></label>
      <label>{t("Working directory")}<input value={cwd} onChange={event => setCwd(event.target.value)} aria-label={t("Task working directory")} required /></label>
      <label>{t("Linux command")}<textarea value={command} onChange={event => setCommand(event.target.value)} aria-label={t("Background command")} placeholder="python3 script.py" maxLength={16384} rows={5} required autoFocus /></label>
      <p>{t("Runs in a separate login shell, not the active terminal environment. Include virtual environment activation in your command. Tasks survive browser and bridge restarts, but not WSL shutdown or a Windows reboot.")}</p>
      {actionError ? <div className="activity-action-error" role="alert"><SystemMessage text={actionError} /></div> : null}
      <footer><button type="button" disabled={busy} onClick={() => setForm(false)}>{t("Cancel")}</button><button className="primary" disabled={busy || !command.trim()}>{busy ? t("Starting...") : t("Start task")}</button></footer>
    </form></div> : null}
    {confirmation ? <div className="activity-dialog-backdrop"><section className="activity-dialog" role="dialog" aria-modal="true" aria-label={t("Confirm process action")}>
      <header><Icon name="shield" /><h3>{confirmation.kind === "session" ? t("End this terminal session?") : confirmation.signal === "KILL" ? t("Force termination?") : t("Stop this process?")}</h3></header>
      <strong>{confirmation.kind === "process" ? t("{0} / PID {1}", { 0: confirmation.item.name, 1: confirmation.item.pid }) : confirmation.item.title}</strong>
      <p>{confirmation.kind === "session" ? t("This ends the shell and its foreground program. Independently launched background tasks are not stopped.") : confirmation.signal === "KILL" ? t("SIGKILL stops it immediately. Unsaved work may be lost.") : t("SIGTERM asks it to exit. For a background task, its entire process group is stopped.")}</p>
      {actionError ? <div className="activity-action-error" role="alert"><SystemMessage text={actionError} /></div> : null}
      <footer><button disabled={busy} onClick={() => setConfirmation(null)}>{t("Cancel")}</button><button className="danger" disabled={busy} onClick={() => void confirm()}>{busy ? t("Stopping...") : t("Confirm stop")}</button></footer>
    </section></div> : null}
  </div>;
}
