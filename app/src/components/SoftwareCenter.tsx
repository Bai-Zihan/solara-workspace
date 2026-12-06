import { SystemMessage } from "./SystemMessage";
import { getLanguage, t } from "../lib/i18n";
import { useEffect, useMemo, useState } from "react";
import {
  executePackageAction,
  getPackageDetails,
  getPackages,
  launchDesktopApp,
  previewPackageAction
} from "../lib/api";
import type {
  AptPackageActionResult,
  AptPackageDetails,
  AptPackagePlan,
  AptPackageSummary,
  PackageAction,
  ShellRequest,
  StatusPayload
} from "../types";
import { Icon } from "./Icon";

type SoftwareMode = "search" | "installed" | "updates";

function formatBytes(value: number) {
  if (!value) return t("Unknown");
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index > 1 ? 1 : 0)} ${units[index]}`;
}

function PackageMark({ name, section }: { name: string; section: string }) {
  const tone = section.includes("graphics")
    ? "pink"
    : section.includes("video") || section.includes("sound")
      ? "blue"
      : section.includes("dev")
        ? "cyan"
        : "purple";
  return <span className={`software-package-mark ${tone}`}>{name.slice(0, 1).toUpperCase()}</span>;
}

function PackageDescription({ text }: { text: string }) {
  const hasChinese = /\p{Script=Han}/u.test(text);
  if (!text) return <p>{t("No package description is available.")}</p>;
  if (getLanguage() === "zh-CN" ? !hasChinese : hasChinese) return <details className="package-original-description">
    <summary>{t("Original description")}</summary><small>{t("This description comes from the package publisher.")}</small><p data-i18n-content="raw">{text}</p>
  </details>;
  return <p data-i18n-content="raw">{text}</p>;
}

function ConfirmPackageAction({
  plan,
  busy,
  onConfirm,
  onCancel
}: {
  plan: AptPackagePlan;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="software-confirm-backdrop">
      <section className="software-confirm" role="dialog" aria-modal="true" aria-label={t("Confirm {0}", { 0: plan.action })}>
        <header>
          <span><Icon name="shield" /></span>
          <div>
            <strong>{t("Confirm {0}", { 0: plan.action })}</strong>
            <small>{t("APT simulated this operation before any system change.")}</small>
          </div>
        </header>
        <div className="software-confirm-package">
          <code>{plan.package}</code>
          <strong><SystemMessage text={plan.summary} kind="status" /></strong>
        </div>
        <div className="software-change-list" data-i18n-content="raw">
          {plan.changes.length
            ? plan.changes.map((change, index) => <code key={`${change}-${index}`}>{change}</code>)
            : <span>{t("No dependency changes were reported.")}</span>}
        </div>
        <details>
          <summary>{t("Show full APT simulation")}</summary>
          <pre>{plan.raw}</pre>
        </details>
        <footer>
          <button onClick={onCancel} disabled={busy}>{t("Cancel")}</button>
          <button className="danger" onClick={onConfirm} disabled={busy}>
            {busy ? t("Applying...") : t("Confirm {0}", { 0: plan.action })}
          </button>
        </footer>
      </section>
    </div>
  );
}

export function SoftwareCenter({
  status,
  onCommand
}: {
  status: StatusPayload | null;
  onCommand: (request: ShellRequest) => void;
}) {
  const distro = status?.wsl.defaultDistro;
  const [mode, setMode] = useState<SoftwareMode>("search");
  const [query, setQuery] = useState("");
  const [packages, setPackages] = useState<AptPackageSummary[]>([]);
  const [selectedName, setSelectedName] = useState("");
  const [details, setDetails] = useState<AptPackageDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [error, setError] = useState("");
  const [plan, setPlan] = useState<AptPackagePlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [result, setResult] = useState<AptPackageActionResult | null>(null);
  const [message, setMessage] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!distro) {
      setPackages([]);
      setLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      getPackages(mode, query, distro)
        .then((payload) => {
          if (!active) return;
          setPackages(payload.packages);
          setLoading(false);
          setSelectedName((current) => (
            payload.packages.some((item) => item.name === current)
              ? current
              : payload.packages[0]?.name || ""
          ));
        })
        .catch((reason) => {
          if (!active) return;
          setLoading(false);
          setError(reason instanceof Error ? reason.message : "Unable to query APT");
        });
    }, mode === "search" ? 300 : 80);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [mode, query, distro, refreshKey]);

  useEffect(() => {
    if (!selectedName || !distro) {
      setDetails(null);
      return;
    }
    let active = true;
    setDetailsLoading(true);
    getPackageDetails(selectedName, distro)
      .then((payload) => {
        if (active) {
          setDetails(payload);
          setDetailsLoading(false);
        }
      })
      .catch((reason) => {
        if (active) {
          setDetails(null);
          setDetailsLoading(false);
          setError(reason instanceof Error ? reason.message : "Unable to load package details");
        }
      });
    return () => { active = false; };
  }, [selectedName, distro, refreshKey]);

  const counts = useMemo(() => ({
    installed: packages.filter((item) => item.installed).length,
    updates: packages.filter((item) => item.upgradable).length
  }), [packages]);

  async function prepareAction(action: PackageAction) {
    if (!details || !distro) return;
    setPlanLoading(true);
    setMessage("");
    setResult(null);
    try {
      setPlan(await previewPackageAction(action, details.name, distro));
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "APT simulation failed");
    } finally {
      setPlanLoading(false);
    }
  }

  async function confirmAction() {
    if (!plan || !distro) return;
    setActionBusy(true);
    setMessage("");
    try {
      const nextResult = await executePackageAction(plan.action, plan.package, distro);
      setResult(nextResult);
      setMessage(nextResult.ok
        ? `${plan.package} ${plan.action} completed.`
        : nextResult.stderr || "APT operation failed.");
      setPlan(null);
      setRefreshKey((value) => value + 1);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "APT operation failed");
    } finally {
      setActionBusy(false);
    }
  }

  async function launch(id: string) {
    if (!distro) return;
    setMessage("");
    try {
      const response = await launchDesktopApp(id, distro);
      setMessage(response.message);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Application launch failed");
    }
  }

  function showCommands() {
    if (!details) return;
    onCommand({
      id: crypto.randomUUID(),
      cwd: status?.wsl.home,
      command: `printf 'Commands installed by %s:\\n' '${details.name}' && dpkg -L '${details.name}' | grep -E '^/(usr/)?(s?bin)/'`
    });
  }

  if (!distro) {
    return (
      <div className="feature-state">
        <span className="large-state-icon"><Icon name="package" /></span>
        <strong>{t("Connect a WSL distribution first")}</strong>
        <span>{t("The software center installs packages into the selected Ubuntu distribution.")}</span>
      </div>
    );
  }

  return (
    <div className="software-center">
      <aside className="software-browser">
        <div className="software-tabs">
          <button className={mode === "search" ? "active" : ""} onClick={() => setMode("search")}><Icon name="apps" />{t("Discover")}</button>
          <button className={mode === "installed" ? "active" : ""} onClick={() => setMode("installed")}><Icon name="package" />{t("Installed")}</button>
          <button className={mode === "updates" ? "active" : ""} onClick={() => setMode("updates")}><Icon name="refresh" />{t("Updates")}</button>
        </div>
        <label className="software-search">
          <Icon name="apps" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={mode === "search" ? t("Search Ubuntu packages...") : t("Filter {0}...", { 0: mode })}
          />
          {query && <button onClick={() => setQuery("")} aria-label={t("Clear search")}><Icon name="close" /></button>}
        </label>
        <div className="software-list-heading">
          <span>{mode === "search" && !query ? t("Featured from Ubuntu") : t("{0} results", { 0: packages.length })}</span>
          <small>{mode === "installed" ? t("{0} shown", { 0: counts.installed }) : mode === "updates" ? t("{0} updates", { 0: counts.updates }) : distro}</small>
        </div>
        <div className="software-package-list">
          {loading && <LoadingPackages />}
          {!loading && error && <div className="software-list-state error"><SystemMessage text={error} /></div>}
          {!loading && !error && packages.map((item) => (
            <button
              key={item.name}
              className={selectedName === item.name ? "active" : ""}
              onClick={() => setSelectedName(item.name)}
            >
              <PackageMark name={item.name} section={item.section} />
              <span>
                <strong>{item.name}</strong>
                <small>{t(item.installed ? "Installed" : "Available")}{item.section ? ` · ${item.section}` : ""}</small>
              </span>
              <i className={item.upgradable ? "update" : item.installed ? "installed" : ""} />
            </button>
          ))}
          {!loading && !error && !packages.length && (
            <div className="software-list-state">{t("No matching packages.")}</div>
          )}
        </div>
      </aside>

      <section className="software-details">
        {detailsLoading && <LoadingPackages />}
        {!detailsLoading && !details && (
          <div className="software-detail-empty"><Icon name="package" /><span>{t("Select a package to inspect it.")}</span></div>
        )}
        {!detailsLoading && details && (
          <>
            <header className="software-detail-header">
              <PackageMark name={details.name} section={details.section} />
              <div>
                <span className="software-source">{t("Ubuntu APT /")}{details.section || t("Ubuntu package")}</span>
                <h2>{details.name}</h2>
                <PackageDescription text={details.description} />
              </div>
              <div className="software-primary-actions">
                {!details.installed && (
                  <button className="primary" disabled={planLoading} onClick={() => void prepareAction("install")}>
                    {planLoading ? t("Simulating...") : t("Install")}
                  </button>
                )}
                {details.installed && details.upgradable && (
                  <button className="primary" disabled={planLoading} onClick={() => void prepareAction("upgrade")}>
                    {planLoading ? t("Simulating...") : t("Upgrade")}
                  </button>
                )}
                {details.installed && (
                  <button disabled={planLoading} onClick={() => void prepareAction("remove")}>{t("Remove")}</button>
                )}
              </div>
            </header>

            <div className="software-facts">
              <span><small>{t("Available")}</small><strong>{details.version || t("Unknown")}</strong></span>
              <span><small>{t("Installed")}</small><strong>{details.installedVersion || t("Not installed")}</strong></span>
              <span><small>{t("Download")}</small><strong>{formatBytes(details.downloadSize)}</strong></span>
              <span><small>{t("On disk")}</small><strong>{formatBytes(details.installedSize)}</strong></span>
            </div>

            {details.installed && (
              <section className="software-launch-section">
                <div className="section-heading">
                  <strong>{t("Open application")}</strong>
                  <span>{details.launchers.length ? t("WSLg desktop application") : t("Command-line package")}</span>
                </div>
                <div className="software-launchers">
                  {details.launchers.map((launcher) => (
                    <button key={launcher.id} onClick={() => void launch(launcher.id)}>
                      <Icon name="play" />
                      <span><strong>{launcher.name}</strong><small>{launcher.exec}</small></span>
                    </button>
                  ))}
                  {!details.launchers.length && (
                    <button onClick={showCommands}>
                      <Icon name="terminal" />
                      <span><strong>{t("Show installed commands")}</strong><small>{t("Open the package executables in Terminal")}</small></span>
                    </button>
                  )}
                </div>
              </section>
            )}

            <section className="software-metadata">
              <div><strong>{t("Architecture")}</strong><span>{details.architecture || t("Unknown")}</span></div>
              <div><strong>{t("Dependencies")}</strong><span>{details.depends || t("No dependency metadata")}</span></div>
              {details.homepage && <div><strong>{t("Homepage")}</strong><a href={details.homepage} target="_blank" rel="noreferrer">{details.homepage}</a></div>}
            </section>

            {message && <div className={`software-message ${result?.ok === false ? "error" : ""}`}><SystemMessage text={message} kind="status" /></div>}
            {result && (
              <details className="software-result">
                <summary>{t("APT operation log")}</summary>
                <pre>{[result.stdout, result.stderr].filter(Boolean).join("\n")}</pre>
              </details>
            )}
          </>
        )}
      </section>

      {plan && (
        <ConfirmPackageAction
          plan={plan}
          busy={actionBusy}
          onConfirm={() => void confirmAction()}
          onCancel={() => setPlan(null)}
        />
      )}
    </div>
  );
}

function LoadingPackages() {
  return (
    <div className="software-list-state">
      <i className="feature-spinner" />
      <span>{t("Reading APT metadata...")}</span>
    </div>
  );
}
