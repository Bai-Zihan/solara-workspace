import { t } from "../lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { containerAction, getContainers } from "../lib/api";
import type { ContainerEntry, ContainersPayload, StatusPayload } from "../types";
import { Icon } from "./Icon";
import { SystemMessage } from "./SystemMessage";
import "./file-tools.css";

type Change = { action: "start" | "stop" | "restart" | "start-runtime"; entry?: ContainerEntry };

export function ContainersView({ status, refreshToken, visible }: { status: StatusPayload | null; refreshToken: number; visible: boolean }) {
  const distro = status?.wsl.defaultDistro;
  const [data, setData] = useState<ContainersPayload | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [change, setChange] = useState<Change | null>(null);
  const [log, setLog] = useState<{ entry: ContainerEntry; text: string } | null>(null);
  const loading = useRef(false);

  const refresh = useCallback(async (force = false) => {
    if (!distro || loading.current) return;
    loading.current = true;
    try { setData(await getContainers(distro, force)); setError(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to connect to containers"); }
    finally { loading.current = false; }
  }, [distro]);

  useEffect(() => { void refresh(true); }, [refresh, refreshToken]);
  useEffect(() => {
    if (!visible || busy) return;
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 8000);
    return () => window.clearInterval(timer);
  }, [refresh, visible, busy]);

  async function applyChange() {
    if (!change || busy) return;
    setBusy(true); setError("");
    try {
      const result = await containerAction(change.action, change.entry?.id, distro, true);
      setMessage(result.message || "Action completed");
      setChange(null);
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Action failed"); }
    finally { setBusy(false); }
  }

  async function showLogs(entry: ContainerEntry) {
    if (busy) return;
    setBusy(true);
    try { const result = await containerAction("logs", entry.id, distro); setLog({ entry, text: result.text || "" }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to read logs"); }
    finally { setBusy(false); }
  }

  if (!distro) return <div className="feature-state"><Icon name="box" /><strong>{t("Connect a WSL distribution first")}</strong></div>;
  return <div className="containers-view">
    <div className="container-heading"><div><strong>{data?.provider || data?.runtime || t("Container runtime")}</strong><small>{data?.version || t("Checking connection")}</small></div><button disabled={busy} onClick={() => void refresh(true)}><Icon name="refresh" />{t("Refresh connection")}</button></div>
    {error && <div className="preview-notice error" role="alert"><SystemMessage text={error} /></div>}
    {message && <div className="container-message" role="status"><SystemMessage text={message} kind="status" /></div>}
    {!data && !error && <div className="feature-state"><i className="feature-spinner" />{t("Connecting to the container engine...")}</div>}
    {data && !data.available && <div className="feature-state"><span className="large-state-icon"><Icon name="box" /></span><strong>{data.installed ? t("Container engine is offline") : t("No container client detected")}</strong><span><SystemMessage text={data.message || "Container engine is offline"} /></span>{data.canStart && <button disabled={busy} onClick={() => setChange({ action: "start-runtime" })}>{t("Start existing Docker Desktop")}</button>}<small>{t("No second engine is installed automatically.")}</small></div>}
    {data?.available && <>
      {data.message && <p className="container-provider-note"><SystemMessage text={data.message} kind="status" /></p>}
      <div className="feature-summary-strip"><span><small>{t("Containers")}</small><strong>{data.entries.length}</strong></span><span><small>{t("Running")}</small><strong>{data.entries.filter(item => item.state === "running").length}</strong></span><span><small>{t("Connection")}</small><strong>{t("Ready")}</strong></span></div>
      <div className="container-list">
        {data.entries.map(entry => <article className="container-row" key={entry.id}>
          <span className={`container-state ${entry.state === "running" ? "running" : ""}`} />
          <div title={entry.id}><strong>{entry.name || entry.id.slice(0, 12)}</strong><small>{entry.image}</small></div>
          <span className="container-status">{t(entry.state)}<small>{entry.ports || t("No published ports")}</small></span>
          <div className="container-controls">
            <button disabled={busy} onClick={() => void showLogs(entry)}>{t("Logs")}</button>
            <button disabled={busy} onClick={() => setChange({ action: entry.state === "running" ? "stop" : "start", entry })}>{entry.state === "running" ? t("Stop") : t("Start")}</button>
            {entry.state === "running" && <button disabled={busy} onClick={() => setChange({ action: "restart", entry })}>{t("Restart")}</button>}
          </div>
        </article>)}
        {!data.entries.length && <div className="feature-empty">{t("The engine is ready. Create containers using Docker or Compose in a terminal; they will appear here.")}</div>}
      </div>
    </>}
    {log && <section className="container-log"><header><strong>{log.entry.name}{t("- last 200 log lines")}</strong><button disabled={busy} onClick={() => void showLogs(log.entry)}>{t("Refresh")}</button><button onClick={() => setLog(null)} aria-label={t("Close logs")}><Icon name="close" /></button></header><pre data-i18n-content="raw">{log.text || t("No logs yet.")}</pre></section>}
    {change && <div className="file-dialog-backdrop"><section className="file-dialog" role="dialog" aria-modal="true" aria-label={t("Confirm container action")}><header><strong>{change.action === "start-runtime" ? t("Start Docker Desktop?") : t("{0} {1}?", { 0: t(change.action), 1: change.entry?.name || change.entry?.id.slice(0, 12) })}</strong></header><p>{change.action === "start-runtime" ? t("Starts your existing Docker Desktop engine. No new engine or container will be installed.") : t("This changes the selected real container. Stopping or restarting may interrupt its running application. Other containers will not be changed.")}</p>{error && <p role="alert"><SystemMessage text={error} /></p>}<footer><button disabled={busy} onClick={() => setChange(null)}>{t("Cancel")}</button><button disabled={busy} className="primary" onClick={() => void applyChange()}>{busy ? t("Working...") : t("Confirm")}</button></footer></section></div>}
  </div>;
}
