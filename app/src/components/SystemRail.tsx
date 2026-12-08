import { useEffect, useState } from "react";
import { t } from "../lib/i18n";
import type { AppearanceState, FeatureSurface, OperationRequest, StatusPayload, SystemState } from "../types";
import { Icon } from "./Icon";
import { WallpaperSurface } from "./WallpaperSurface";
import { displayWallpaperName } from "../lib/appearance";

function bytes(value: number) {
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GiB`;
}

function rate(value: number) {
  if (value < 1024) return `${Math.round(value)} B/s`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KiB/s`;
  return `${(value / 1024 ** 2).toFixed(1)} MiB/s`;
}

function Metric({
  icon,
  label,
  value,
  headline,
  samples,
  maximum = 100,
  tone
}: {
  icon: "cpu" | "memory" | "disk" | "network";
  label: string;
  value: string;
  headline: string;
  samples: number[];
  maximum?: number;
  tone: string;
}) {
  const points = samples.filter(Number.isFinite).slice(-30).map((sample, index, values) => ({
    x: 200 - (values.length - 1 - index) * 200 / 29,
    y: 35 - Math.min(1, Math.max(0, sample / maximum)) * 32
  }));
  const path = points.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
  return (
    <div className="rail-metric">
      <div className="rail-heading">
        <span><Icon name={icon} />{t(label)}</span>
        <strong>{headline}</strong>
      </div>
      <div className="sparkline" aria-hidden="true">
        <svg viewBox="0 0 200 38" preserveAspectRatio="none">
          {points.length > 1 && <path className={tone} d={path} />}
          {points.length === 1 && <circle className={tone} cx={points[0].x} cy={points[0].y} r="1.5" />}
        </svg>
      </div>
      <div className="metric-sub">{t(value)}</div>
    </div>
  );
}

export function SystemRail({
  status,
  appearance,
  onRefresh,
  onOpenSurface,
  onOpenOperations
}: {
  status: StatusPayload | null;
  appearance: AppearanceState;
  onRefresh: () => void;
  onOpenSurface: (surface: FeatureSurface) => void;
  onOpenOperations: (request: Omit<OperationRequest, "id">) => void;
}) {
  const memory = status?.system;
  const connected = status?.wsl.installed;
  const linuxAvailable = Boolean(status?.wsl.kernel);
  const distro = status?.wsl.defaultDistro || "";
  const [history, setHistory] = useState<{ distro: string; samples: Array<{ system: SystemState; linux: boolean }> }>({ distro: "", samples: [] });
  useEffect(() => {
    if (!memory) return;
    setHistory(current => ({ distro, samples: [...(current.distro === distro ? current.samples : []).slice(-29), { system: memory, linux: linuxAvailable }] }));
  }, [memory, distro, linuxAvailable]);
  const samples = history.distro === distro ? history.samples : [];
  const networkSamples = samples.filter(item => item.linux).map(item => (item.system.networkRxRate || 0) + (item.system.networkTxRate || 0));
  return (
    <aside className="system-rail">
      <section className="glass-card system-summary">
        <div className="rail-heading">
          <span><Icon name="cpu" />{t("System")}</span>
          <button className="icon-button" onClick={onRefresh} aria-label={t("Refresh status")}><Icon name="refresh" /></button>
        </div>
        <div className="system-orbit">
          <span className={connected ? "online" : "offline"} />
          <div>
            <strong>{connected ? status?.wsl.osName || status?.wsl.defaultDistro : t("WSL unavailable")}</strong>
            <small>{connected ? status?.wsl.kernel || t("Linux bridge connected") : t("No distro connected")}</small>
          </div>
        </div>
      </section>
      <button
        className="glass-card wallpaper-showcase"
        onClick={() => onOpenSurface("system")}
        aria-label={t("Open wallpaper settings for {0}", { 0: displayWallpaperName(appearance.wallpaperId, appearance.wallpaperName) })}
      >
        <span className="wallpaper-showcase-image">
          <WallpaperSurface
            source={appearance.wallpaperSource}
            poster={appearance.wallpaperPoster}
            type={appearance.wallpaperType}
            fit={appearance.fit}
            motionEnabled={false}
            thumbnail
          />
          <i>{t("Wallpaper")}</i>
        </span>
        <span className="wallpaper-showcase-info">
          <span>
            <strong>{displayWallpaperName(appearance.wallpaperId, appearance.wallpaperName)}</strong>
            <small>
              {appearance.wallpaperType === "image"
                ? t("Static wallpaper")
                : appearance.motionEnabled ? t("Dynamic wallpaper active") : t("Motion paused")}
            </small>
          </span>
          <span className="wallpaper-showcase-palette" aria-hidden="true">
            <i style={{ background: appearance.palette.accentDark }} />
            <i style={{ background: appearance.palette.accent }} />
            <i style={{ background: appearance.palette.accentBright }} />
          </span>
          <Icon name="chevron" />
        </span>
      </button>
      <section className="glass-card metric-stack">
        <Metric icon="cpu" label="CPU" value={memory ? t("Host logical cores: {0}", { 0: memory.cpuCores }) : "Reading..."} headline={memory ? `${memory.cpuPercent}%` : t("Reading...")} samples={samples.map(item => item.system.cpuPercent)} tone="purple" />
        <Metric icon="memory" label="Memory" value={memory ? `${bytes(memory.memoryUsed)} / ${bytes(memory.memoryTotal)}` : "Reading..."} headline={memory ? `${memory.memoryPercent}%` : t("Reading...")} samples={samples.map(item => item.system.memoryPercent)} tone="pink" />
        <Metric icon="disk" label="Linux disk" value={memory?.diskTotal ? `${bytes(memory.diskUsed)} / ${bytes(memory.diskTotal)}` : "Unavailable"} headline={memory?.diskTotal ? `${memory.diskPercent}%` : t("Unavailable")} samples={samples.filter(item => item.linux && item.system.diskTotal > 0).map(item => item.system.diskPercent)} tone="blue" />
        <Metric icon="network" label="Network" value={linuxAvailable && memory ? `↓ ${rate(memory.networkRxRate || 0)}  ↑ ${rate(memory.networkTxRate || 0)}` : "Unavailable"} headline={linuxAvailable && memory ? rate((memory.networkRxRate || 0) + (memory.networkTxRate || 0)) : t("Unavailable")} samples={networkSamples} maximum={Math.max(1024, ...networkSamples)} tone="cyan" />
        <p className="metric-sampling-note" title={t("CPU: WSL when available, otherwise Windows. Memory: Windows host. Disk and network: WSL.")}>
          <span>{t("Samples every 30 s while visible")}</span>
          <span>{t("Memory: Windows; disk/network: WSL")}</span>
        </p>
      </section>
      <section className="glass-card quick-controls">
        <h3>{t("Quick controls")}</h3>
        <button onClick={() => onOpenOperations({ tool: "services" })}><Icon name="play" /><span>{t("Manage services")}</span><Icon name="chevron" /></button>
        <button onClick={() => onOpenSurface("software")}><Icon name="refresh" /><span>{t("System update")}</span><Icon name="chevron" /></button>
        <button onClick={() => onOpenSurface("system")}><Icon name="settings" /><span>{t("WSL settings")}</span><Icon name="chevron" /></button>
      </section>
    </aside>
  );
}
