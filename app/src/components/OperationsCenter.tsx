import { t } from "../lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { changeService, getJobLog, getOperationProjects, getPorts, getProjectOperations, getService, getServices, getStorage, runProjectOperation, signalJob, signalProcess } from "../lib/api";
import { findOperations, operationTools } from "../lib/operations";
import { useDialog } from "../lib/useDialog";
import type { BackgroundJob, FeatureSurface, OperationProject, OperationRequest, OperationService, OperationTool, PortsPayload, ProjectOperations, ServiceAction, ServiceDetail, StatusPayload, StoragePayload } from "../types";
import { DirectoryPicker } from "./DirectoryPicker";
import { SystemMessage } from "./SystemMessage";
import { Icon } from "./Icon";
import "./operations.css";

type ConfirmAction = { title: string; titleValues?: Record<string, unknown>; description: string; command?: string; danger?: boolean; run: () => Promise<void> };
const failure = (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  if (/changed|identity|no longer exists|ended or/.test(message)) return "状态或文件已发生变化，请刷新后重新确认。刚才选择的目标可能已结束或被修改。";
  if (/limited to|inside the Linux home/.test(message)) return "该操作只允许使用 Linux 用户目录内的文件夹。可以点“选择文件夹”重新选择。";
  if (/timed out|too long|did not respond/.test(message)) return "等待操作结果超时。请先刷新实际状态，不要连续重复提交；服务操作可能仍在完成。";
  if (/not declared|Choose an available/.test(message)) return "运行项已不可用，请重新读取项目并选择列表中的脚本或文件。";
  if (/package.json|JSON/.test(message)) return "Could not read project configuration. Check that package.json is valid JSON.";
  return message || "操作未完成，请刷新状态后重试";
};
const quote = (value: string) => `'${value.replaceAll("'", `'"'"'`)}'`;
const parent = (value: string) => value.slice(0, value.lastIndexOf("/")) || "/";
const bytes = (value: number) => value >= 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(1)} GB` : value >= 1024 ** 2 ? `${(value / 1024 ** 2).toFixed(1)} MB` : `${(value / 1024).toFixed(1)} KB`;
const serviceState = (value: string) => ({ active: "运行中", inactive: "未运行", failed: "启动失败", activating: "启动中", deactivating: "停止中" })[value] || value;
const jobState = (value: BackgroundJob["state"]) => ({ starting: "准备启动", running: "运行中", succeeded: "已完成", failed: "运行失败", cancelled: "已停止", interrupted: "已中断" })[value];

function AdvancedCommand({ command }: { command: string }) {
  return <details className="operation-advanced"><summary>{t("Advanced: underlying command")}</summary><code>{command}</code><small>{t("For reference only. You do not need to copy or enter these commands.")}</small></details>;
}

function Confirmation({ action, onClose }: { action: ConfirmAction; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useDialog(onClose, busy);
  return <div className="file-dialog-backdrop" ref={dialogRef}><section className="file-dialog operation-confirm" role="dialog" aria-modal="true" aria-label={t(action.title, action.titleValues)}>
    <header><Icon name="shield" /><strong>{t(action.title, action.titleValues)}</strong></header><p>{t(action.description)}</p>
    {action.command && <AdvancedCommand command={action.command} />}
    {error && <p className="operation-error" role="alert"><SystemMessage text={error} /></p>}
    <footer><button disabled={busy} onClick={onClose}>{t("Cancel")}</button><button className={action.danger ? "danger" : "primary"} disabled={busy} onClick={async () => {
      setBusy(true); setError("");
      try { await action.run(); onClose(); } catch (reason) { setError(failure(reason)); }
      finally { setBusy(false); }
    }}>{busy ? t("Working, please wait...") : t("Confirm action")}</button></footer>
  </section></div>;
}

function PortsPanel({ distro, refreshToken, confirm, onOpenSurface }: { distro: string; refreshToken: number; confirm: (action: ConfirmAction) => void; onOpenSurface: (surface: FeatureSurface) => void }) {
  const [data, setData] = useState<PortsPayload | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { setData(await getPorts(distro)); } catch (reason) { setError(failure(reason)); }
    finally { setLoading(false); }
  }, [distro]);
  useEffect(() => { void refresh(); }, [refresh, refreshToken]);
  const rows = (data?.entries || []).filter(item => `${item.port} ${item.address} ${item.protocol} ${item.processes.map(process => process.name + " " + process.command).join(" ")}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="operation-panel">
    <div className="operation-heading"><div><h2>{t("Ports and owners")}</h2><p>{t("Enter a port to see which Linux program is using it.")}</p></div><button disabled={loading} onClick={() => void refresh()}><Icon name="refresh" />{t("Refresh")}</button></div>
    <label className="operation-search"><Icon name="search" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={t("Port or program, for example 3000")} /></label>
    <p className="operation-hint">{t("Shows listening ports in this WSL distribution, not Windows processes. System or container ports may hide their owners; use Services or Containers for those.")}</p>
    {error && <p className="operation-error" role="alert"><SystemMessage text={error} /></p>}{message && <p className="operation-success" role="status"><SystemMessage text={message} kind="status" /></p>}
    {loading && <p className="operation-loading"><i className="feature-spinner" />{t("Reading port status...")}</p>}
    <div className="operation-port-list">{rows.map((item, index) => <article key={`${item.protocol}-${item.address}-${item.port}-${index}`}>
      <div className="operation-port"><strong>{item.port}</strong><small>{item.protocol.toUpperCase()}</small></div>
      <div><strong>{item.processes.map(process => process.name).join(", ") || t("System program / owner unavailable")}</strong><code>{item.address || "*"}:{item.port}</code>{item.processes.map(process => <small key={process.pid}>{t("PID")}{process.pid} · {process.command.slice(0, 120)}</small>)}</div>
      <div className="operation-row-buttons">{item.processes.length ? item.processes.map(process => <button disabled={loading} key={process.pid} onClick={() => confirm({
        title: `结束 ${process.name}？`, danger: true,
        description: `将向进程 ${process.pid} 发送正常结束请求。该进程使用的所有端口和其他任务都可能停止，不只是端口 ${item.port}。系统会核对进程身份，避免结束已被复用的 PID。`,
        command: `kill -TERM ${process.pid}`,
        run: async () => { await signalProcess(process.pid, process.identity, distro, "TERM"); setMessage("已发送结束请求。程序可能需要片刻退出；如果端口仍在，请刷新状态。"); await refresh(); }
      })}>{t("End process")}{item.processes.length > 1 ? ` ${process.pid}` : ""}</button>) : <button onClick={() => onOpenSurface("activity")}>{t("View processes")}</button>}</div>
    </article>)}</div>
    {!loading && !error && !rows.length && <div className="operation-empty">{query ? t("No matching listening ports") : t("No listening ports")}</div>}
    <AdvancedCommand command="ss -lntup" />
  </div>;
}

function ServicesPanel({ distro, refreshToken, confirm, initialUnit }: { distro: string; refreshToken: number; confirm: (action: ConfirmAction) => void; initialUnit?: string }) {
  const [entries, setEntries] = useState<OperationService[]>([]);
  const [selected, setSelected] = useState(initialUnit || "");
  const [detail, setDetail] = useState<ServiceDetail | null>(null);
  const [query, setQuery] = useState(initialUnit || "");
  const [failedOnly, setFailedOnly] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { setEntries((await getServices(distro)).entries); } catch (reason) { setError(failure(reason)); }
    finally { setLoading(false); }
  }, [distro]);
  useEffect(() => { void refresh(); }, [refresh, refreshToken]);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    setDetailLoading(true); setDetail(null); setError("");
    getService(selected, distro).then(value => { if (active) setDetail(value); })
      .catch(reason => { if (active) setError(failure(reason)); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selected, distro, reload, refreshToken]);
  const rows = entries.filter(item => (!failedOnly || item.active === "failed") && `${item.name} ${item.description}`.toLowerCase().includes(query.toLowerCase()));
  const actionLabel: Record<ServiceAction, string> = { start: "启动", stop: "停止", restart: "重启", enable: "设为随 WSL 启动", disable: "取消随 WSL 启动" };
  function requestAction(action: ServiceAction) {
    if (!detail) return;
    const current = detail;
    confirm({ title: "{0} {1}?", titleValues: { 0: actionLabel[action], 1: current.name }, danger: action === "stop" || action === "restart" || action === "disable",
      description: `${actionLabel[action]}此 Linux 系统服务需要管理员权限，可能影响依赖它的应用。这里的启动设置指 Ubuntu 启动时运行，不代表自动启动 Windows。只修改当前选中的服务，不批量操作其他服务。`,
      command: `sudo systemctl ${action} ${quote(current.name)}`,
      run: async () => { const result = await changeService(current, action, distro); setDetail(result.service); setMessage(`${actionLabel[action]}已完成，当前状态：${serviceState(result.service.active)}`); await refresh(); }
    });
  }
  return <div className="operation-panel">
    <div className="operation-heading"><div><h2>{t("Service management")}</h2><p>{t("Inspect state, start or stop services and read logs without learning systemctl.")}</p></div><button disabled={loading || detailLoading} onClick={() => { void refresh(); setReload(value => value + 1); }}><Icon name="refresh" />{t("Refresh")}</button></div>
    <div className="operation-filter-row"><label className="operation-search"><Icon name="search" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={t("Search by service name or description")} /></label><label><input type="checkbox" checked={failedOnly} onChange={event => setFailedOnly(event.target.checked)} />{t("Show failures only")}</label></div>
    {error && <p className="operation-error" role="alert"><SystemMessage text={error} /></p>}{message && <p className="operation-success" role="status"><SystemMessage text={message} kind="status" /></p>}
    <div className="operation-services"><div className="operation-service-list">{loading && !entries.length ? <p>{t("Reading services...")}</p> : rows.map(item => <button className={selected === item.name ? "selected" : ""} key={item.name} onClick={() => { setSelected(item.name); setMessage(""); }}>
      <span className={`operation-dot ${item.active}`} /><span><strong>{item.name}</strong><small data-i18n-content="name">{item.description}</small></span><small>{t(serviceState(item.active))}</small>
    </button>)}{!loading && !rows.length && <p className="operation-empty">{t("No matching services")}</p>}</div>
    <div className="operation-service-detail">{detailLoading ? <p>{t("Reading state and recent logs...")}</p> : detail ? <>
      <h3>{detail.name}</h3><p>{detail.description}</p>
      <dl className="operation-facts"><div><dt>{t("Status")}</dt><dd>{t(serviceState(detail.active))} / {t(detail.sub)}</dd></div><div><dt>{t("Process")}</dt><dd>{detail.pid || t("Not running")}</dd></div><div><dt>{t("Startup")}</dt><dd>{detail.startup === "enabled" ? t("Starts with WSL") : detail.startup === "disabled" ? t("Does not start automatically") : t(detail.startup)}</dd></div></dl>
      <div className="operation-row-buttons"><button disabled={!detail.controllable} onClick={() => requestAction(detail.active === "active" ? "stop" : "start")}>{detail.active === "active" ? t("Stop service") : t("Start service")}</button><button disabled={!detail.controllable || detail.active !== "active"} onClick={() => requestAction("restart")}>{t("Restart service")}</button>{["enabled", "disabled"].includes(detail.startup) && <button disabled={!detail.controllable} onClick={() => requestAction(detail.startup === "enabled" ? "disable" : "enable")}>{detail.startup === "enabled" ? t("Disable automatic startup") : t("Starts with WSL")}</button>}</div>
      {!detail.controllable && <p className="operation-hint">{t("Core services are read-only here. Masked units and templates without an instance cannot be changed. Use Terminal for advanced operations.")}</p>}
      <h4>{t("Latest 100 log lines")}</h4>{detail.warning && <p className="operation-hint">{detail.warning}</p>}<pre className="operation-log">{detail.logs || t("No readable logs")}</pre>
      <AdvancedCommand command={`systemctl status ${quote(detail.name)} --no-pager\njournalctl -u ${quote(detail.name)} -n 100 --no-pager`} />
    </> : <div className="operation-empty">{t("Select a service to inspect its state and controls")}</div>}</div></div>
  </div>;
}

function StoragePanel({ distro, initialPath, onOpenFiles }: { distro: string; initialPath?: string; onOpenFiles: (path: string) => void }) {
  const [path, setPath] = useState(initialPath || "~");
  const [data, setData] = useState<StoragePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [picker, setPicker] = useState(false);
  async function scan(target = path) {
    setLoading(true); setError(""); setPath(target);
    try { const result = await getStorage(target, distro); setData(result); setPath(result.path); }
    catch (reason) { setError(failure(reason)); }
    finally { setLoading(false); }
  }
  return <div className="operation-panel">
    <div className="operation-heading"><div><h2>{t("Disk and storage")}</h2><p>{t("Find large folders, then organize them in Files.")}</p></div></div>
    <div className="operation-folder-row"><code>{path === "~" ? t("Linux home directory") : path}</code><button disabled={loading} onClick={() => setPicker(true)}><Icon name="folder" />{t("Choose folder")}</button><button className="primary" disabled={loading} onClick={() => void scan()}>{loading ? t("Scanning...") : t("Start scan")}</button></div>
    <details className="operation-advanced"><summary>{t("Advanced: enter a Linux path")}</summary><input aria-label={t("Storage scan path")} value={path} onChange={event => setPath(event.target.value)} disabled={loading} /></details>
    <p className="operation-hint">{t("Analysis only; no files are deleted. Scans do not follow symlinks or cross filesystems. Inaccessible locations are reported as incomplete results.")}</p>
    {error && <p className="operation-error" role="alert"><SystemMessage text={error} /></p>}
    {loading && <p className="operation-loading"><i className="feature-spinner" />{t("Calculating folder sizes; large directories may take a moment...")}</p>}
    {data && <>
      <div className="operation-stat-grid"><span><small>{t("Scanned usage")}</small><strong>{bytes(data.totalBytes)}</strong></span><span><small>{t("Free disk space")}</small><strong>{bytes(data.diskFreeBytes)}</strong></span><span><small>{t("Disk capacity")}</small><strong>{bytes(data.diskTotalBytes)}</strong></span></div>
      <div className="operation-section-title"><strong title={data.path}>{data.path}</strong>{data.path !== data.home && <button disabled={loading} onClick={() => void scan(parent(data.path))}>{t("Inspect parent folder")}</button>}<button onClick={() => onOpenFiles(data.path)}>{t("Open in Files")}</button></div>
      {data.partial && <p className="operation-error">{t("These results are incomplete; do not assume all files were counted.")}{data.warning ? <SystemMessage text={data.warning} kind="status" /> : t("Showing the largest {0} items.", { 0: data.entries.length })}</p>}
      <div className="operation-storage-list">{data.entries.map(item => <article key={item.path}><Icon name={item.directory ? "folder" : "document"} /><div><strong title={item.path} data-i18n-content="name">{item.name}</strong><span className="operation-size-track"><i style={{ width: `${Math.min(100, item.sizeBytes / Math.max(1, data.totalBytes) * 100)}%` }} /></span></div><strong>{bytes(item.sizeBytes)}</strong><button disabled={loading} onClick={() => item.directory ? void scan(item.path) : onOpenFiles(parent(item.path))}>{item.directory ? t("Inspect usage") : t("Locate file")}</button></article>)}</div>
      {!data.entries.length && <p className="operation-empty">{t("This folder has no displayable content")}</p>}
      <AdvancedCommand command={`du --all --max-depth=1 --one-file-system --block-size=1 -- ${quote(data.path)}`} />
    </>}
    {picker && <DirectoryPicker distro={distro} initialPath={path} onClose={() => setPicker(false)} onChoose={value => { setPath(value); setPicker(false); }} />}
  </div>;
}

function ProjectsPanel({ distro, initialPath, visible, confirm, onOpenFiles, onOpenSurface }: { distro: string; initialPath?: string; visible: boolean; confirm: (action: ConfirmAction) => void; onOpenFiles: (path: string) => void; onOpenSurface: (surface: FeatureSurface) => void }) {
  const [projects, setProjects] = useState<OperationProject[]>([]);
  const [path, setPath] = useState(initialPath || "");
  const [info, setInfo] = useState<ProjectOperations | null>(null);
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const [job, setJob] = useState<BackgroundJob | null>(null);
  const [log, setLog] = useState("");
  useEffect(() => {
    let active = true;
    getOperationProjects(distro).then(value => { if (active) setProjects(value.projects); }).catch(reason => { if (active) setError(failure(reason)); });
    return () => { active = false; };
  }, [distro, reload]);
  useEffect(() => {
    if (!path) { setInfo(null); return; }
    let active = true;
    setLoading(true); setInfo(null); setError("");
    getProjectOperations(path, distro).then(value => { if (active) setInfo(value); })
      .catch(reason => { if (active) setError(failure(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, distro, reload]);
  useEffect(() => {
    if (!job?.id || !visible) return;
    let active = true, inFlight = false;
    const read = async () => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try { const value = await getJobLog(job.id, distro); if (active) { setJob(value.job); setLog(value.text); } }
      catch (reason) { if (active) setError(failure(reason)); }
      finally { inFlight = false; }
    };
    const timer = window.setInterval(() => { if (job.state === "starting" || job.state === "running") void read(); }, 2500);
    void read();
    return () => { active = false; window.clearInterval(timer); };
  }, [job?.id, job?.state, distro, visible]);
  function start(action: "script" | "python", name: string, command: string) {
    if (!info) return;
    const project = info;
    confirm({ title: `运行 ${name}？`, description: `将在 ${project.path} 中以当前 Linux 用户运行项目代码。项目脚本及其相关钩子可能读写文件或访问网络，请只运行你信任的项目。任务在独立后台会话中运行，关闭窗口不会停止它。`,
      command, run: async () => { setJob(await runProjectOperation(project, action, name, distro)); setLog(""); setError(""); }
    });
  }
  const running = job?.state === "running" || job?.state === "starting";
  return <div className="operation-panel">
    <div className="operation-heading"><div><h2>{t("Project runner")}</h2><p>{t("Choose a project and run target, then start and inspect output without composing commands.")}</p></div><button disabled={loading} onClick={() => setReload(value => value + 1)}><Icon name="refresh" />{t("Refresh")}</button></div>
    <div className="operation-folder-row"><code>{path || t("No project selected")}</code><button onClick={() => setPicker(true)}><Icon name="folder" />{t("Choose project folder")}</button>{info && <button onClick={() => onOpenFiles(info.path)}>{t("Open files")}</button>}</div>
    {!path && <div className="operation-project-list">{projects.map(project => <button key={project.path} onClick={() => setPath(project.path)}><Icon name="code" /><span><strong>{project.name}</strong><small>{project.path}</small></span><small>{project.kind}</small></button>)}{!projects.length && <p className="operation-empty">{t("No projects found in the first two levels of your home. Choose a folder manually.")}</p>}</div>}
    <details className="operation-advanced"><summary>{t("Advanced: enter project path")}</summary><form onSubmit={event => { event.preventDefault(); const input = new FormData(event.currentTarget).get("path"); if (typeof input === "string") setPath(input); }}><input key={path} name="path" defaultValue={path} placeholder="~/projects/my-app" /><button>{t("Read project")}</button></form></details>
    {error && <p className="operation-error" role="alert"><SystemMessage text={error} /></p>}{loading && <p>{t("Reading project run targets...")}</p>}
    {info && <>
      <h3>{info.name}</h3>
      {info.scripts.length > 0 && <><h4>{t("Declared project scripts ·")}{info.manager}</h4>{!info.managerAvailable && <div className="operation-error">{t("No usable Linux Node.js /")}{info.manager}{t(". Windows package managers are not used to run Linux projects.")}<button onClick={() => onOpenSurface("software")}>{t("Open software center")}</button></div>}
        <div className="operation-script-list">{info.scripts.map(script => <article key={script.name}><div><strong data-i18n-content="name">{script.name}</strong><details><summary>{t("View script contents")}</summary><code>{script.command}</code></details></div><button disabled={!info.managerAvailable || running} onClick={() => start("script", script.name, `${info.manager} run ${quote(script.name)}`)}><Icon name="play" />{t("Run")}</button></article>)}</div>
      </>}
      {info.pythonFiles.length > 0 && <><h4>{t("Python files")}</h4><div className="operation-script-list">{info.pythonFiles.map(name => <article key={name}><div><strong data-i18n-content="name">{name}</strong><small>{t("Prefer the project's .venv, otherwise Linux Python 3")}</small></div><button disabled={!info.pythonAvailable || running} onClick={() => start("python", name, `python3 ${quote(name)}`)}><Icon name="play" />{t("Run")}</button></article>)}</div></>}
      {!info.pythonFiles.length && !info.scripts.length && <p className="operation-empty">{t("No package.json scripts or top-level Python files. Choose the project root; use Terminal for other project types.")}</p>}
    </>}
    {job && <section className="operation-job"><header><div><strong>{job.title}</strong><small>{t(jobState(job.state))}{job.exitCode !== null ? t(" · exit code {0}", { 0: job.exitCode }) : ""}</small></div>{running && <button onClick={() => confirm({ title: "停止这个项目任务？", danger: true, description: "只结束这个任务的进程组，不结束其他终端或项目。已写入文件的内容不会撤销。", run: async () => { await signalJob(job.id, distro, "TERM"); const value = await getJobLog(job.id, distro); setJob(value.job); setLog(value.text); } })}>{t("Stop task")}</button>}<button onClick={() => onOpenSurface("activity")}>{t("All tasks")}</button></header><pre className="operation-log" data-i18n-content="raw">{log || (running ? t("Waiting for program output...") : t("This task wrote no output"))}</pre></section>}
    <p className="operation-hint">{t("Project actions are limited to your Linux home. Python arguments are not supported yet; use Terminal for complex configurations. Manage started tasks in Activity Monitor.")}</p>
    {picker && <DirectoryPicker distro={distro} initialPath={path || "~"} onClose={() => setPicker(false)} onChoose={value => { setPath(value); setPicker(false); }} />}
  </div>;
}

export function OperationsCenter({ status, request, refreshToken, visible, onOpenFiles, onOpenSurface }: {
  status: StatusPayload | null; request?: OperationRequest; refreshToken: number; visible: boolean;
  onOpenFiles: (path: string) => void; onOpenSurface: (surface: FeatureSurface) => void;
}) {
  const distro = status?.wsl.defaultDistro;
  const [selected, setSelected] = useState<OperationTool | null>(() => {
    const matches = findOperations(request?.query || "");
    return request?.tool || (request?.query && matches.length === 1 ? matches[0].id : null);
  });
  const [query, setQuery] = useState(request?.query || "");
  const [confirmation, setConfirmation] = useState<ConfirmAction | null>(null);
  const matches = useMemo(() => findOperations(query), [query]);
  if (!distro) return <div className="feature-state"><Icon name="box" /><strong>{t("Connect a WSL distribution first")}</strong></div>;
  return <div className="operations-center">
    <aside className="operations-nav"><div><Icon name="book" /><strong>{t("Operations Center")}</strong><small>{t("Common tasks without memorizing commands")}</small></div><button className={!selected ? "active" : ""} onClick={() => { setSelected(null); setQuery(""); }}><Icon name="apps" />{t("All operations")}</button>{operationTools.map(tool => <button key={tool.id} className={selected === tool.id ? "active" : ""} onClick={() => { setSelected(tool.id); setQuery(""); }}><Icon name={tool.icon} />{t(tool.title)}</button>)}<span /><button onClick={() => onOpenSurface("files")}><Icon name="folder" />{t("File management")}</button><button onClick={() => onOpenSurface("software")}><Icon name="package" />{t("Software installation")}</button><button onClick={() => onOpenSurface("containers")}><Icon name="box" />{t("Containers")}</button><button onClick={() => onOpenSurface("activity")}><Icon name="cpu" />{t("Background tasks")}</button></aside>
    <main className="operations-content">{!selected ? <div className="operation-panel"><div className="operation-intro"><small>{t("LINUX, MADE APPROACHABLE")}</small><h2>{t("What would you like to do?")}</h2><p>{t("Choose a goal, fill in the parameters and inspect the result. No terminal or AI required.")}</p></div><label className="operation-search"><Icon name="search" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={t("Search operations: ports, services, storage, projects")} /></label><div className="operation-cards">{matches.map(tool => <button key={tool.id} onClick={() => setSelected(tool.id)}><span><Icon name={tool.icon} /></span><strong>{t(tool.title)}</strong><p>{t(tool.description)}</p><small>{t("Open tool")}<Icon name="arrow-right" /></small></button>)}</div>{!matches.length && <div className="operation-empty">{t("No matching operation. Try another keyword or use Terminal.")}<button onClick={() => setQuery("")}>{t("View all")}</button></div>}<p className="operation-hint">{t("Viewing state does not change the system. Ending processes, changing services and running projects require confirmation. Advanced details show the actual commands.")}</p></div> : <>
      {selected === "ports" && <PortsPanel distro={distro} refreshToken={refreshToken} confirm={setConfirmation} onOpenSurface={onOpenSurface} />}
      {selected === "services" && <ServicesPanel key={request?.id} distro={distro} refreshToken={refreshToken} confirm={setConfirmation} initialUnit={request?.unit} />}
      {selected === "storage" && <StoragePanel key={request?.id} distro={distro} initialPath={request?.cwd} onOpenFiles={onOpenFiles} />}
      {selected === "projects" && <ProjectsPanel key={request?.id} distro={distro} initialPath={request?.cwd} visible={visible} confirm={setConfirmation} onOpenFiles={onOpenFiles} onOpenSurface={onOpenSurface} />}
    </>}</main>
    {confirmation && <Confirmation key={confirmation.title} action={confirmation} onClose={() => setConfirmation(null)} />}
  </div>;
}
