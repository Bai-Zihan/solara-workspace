import { t } from "../lib/i18n";
import type { AppearanceState, FeatureSurface, OperationRequest, StatusPayload } from "../types";
import { Icon } from "./Icon";
import { WallpaperSurface } from "./WallpaperSurface";
import { displayWallpaperName } from "../lib/appearance";

function bytes(value: number) {
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function rate(value: number) {
  if (value < 1024) return `${Math.round(value)} B/s`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB/s`;
  return `${(value / 1024 ** 2).toFixed(1)} MB/s`;
}

function Metric({
  icon,
  label,
  value,
  percent,
  tone
}: {
  icon: "cpu" | "memory" | "disk" | "network";
  label: string;
  value: string;
  percent: number;
  tone: string;
}) {
  return (
    <div className="rail-metric">
      <div className="rail-heading">
        <span><Icon name={icon} />{t(label)}</span>
        <strong>{percent}%</strong>
      </div>
      <div className="sparkline" aria-hidden="true">
        <svg viewBox="0 0 200 38" preserveAspectRatio="none">
          <path className={tone} d="M0 28 L10 12 L20 25 L30 18 L40 29 L50 22 L60 26 L70 14 L80 20 L90 28 L100 24 L110 10 L120 24 L130 20 L140 30 L150 16 L160 24 L170 12 L180 25 L190 18 L200 27" />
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
  const networkPercent = Math.min(100, Math.round(((memory?.networkRxRate || 0) + (memory?.networkTxRate || 0)) / 1024 ** 2 * 100));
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
        <Metric icon="cpu" label="CPU" value={`${memory?.cpuCores ?? 0} logical cores`} percent={memory?.cpuPercent ?? 0} tone="purple" />
        <Metric icon="memory" label="Memory" value={memory ? `${bytes(memory.memoryUsed)} / ${bytes(memory.memoryTotal)}` : "Reading..."} percent={memory?.memoryPercent ?? 0} tone="pink" />
        <Metric icon="disk" label="Linux disk" value={memory?.diskTotal ? `${bytes(memory.diskUsed)} / ${bytes(memory.diskTotal)}` : "Reading..."} percent={memory?.diskPercent ?? 0} tone="blue" />
        <Metric icon="network" label="Network" value={`↓ ${rate(memory?.networkRxRate || 0)}  ↑ ${rate(memory?.networkTxRate || 0)}`} percent={networkPercent} tone="cyan" />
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
