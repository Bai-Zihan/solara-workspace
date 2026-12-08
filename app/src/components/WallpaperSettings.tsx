import { SystemMessage } from "./SystemMessage";
import { t } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import {
  appearanceFromWallpaper,
  BUILTIN_WALLPAPER,
  BUILTIN_WALLPAPERS,
  deleteCustomWallpaper,
  displayWallpaperName,
  listCustomWallpapers,
  processWallpaper,
  saveCustomWallpaper
} from "../lib/appearance";
import type { AppearanceState, WallpaperFit, WallpaperRecord } from "../types";
import { Icon } from "./Icon";
import { WallpaperSurface } from "./WallpaperSurface";

export function WallpaperSettings({
  appearance,
  onChange
}: {
  appearance: AppearanceState;
  onChange: (appearance: AppearanceState) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [wallpapers, setWallpapers] = useState<WallpaperRecord[]>(BUILTIN_WALLPAPERS);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState<{ key: string; id: string; name: string } | null>(null);

  useEffect(() => {
    let active = true;
    listCustomWallpapers()
      .then((records) => active && setWallpapers([...BUILTIN_WALLPAPERS, ...records]))
      .catch(() => active && setMessage("The local wallpaper library could not be opened."));
    return () => { active = false; };
  }, []);

  function selectWallpaper(wallpaper: WallpaperRecord) {
    onChange(appearanceFromWallpaper(
      wallpaper,
      appearance.fit,
      appearance.autoTheme,
      appearance.motionEnabled
    ));
    setMessage(""); setNotice({ key: "{0} is now active.", id: wallpaper.id, name: wallpaper.name });
  }

  async function addWallpaper(file?: File) {
    if (!file) return;
    setBusy(true);
    setNotice(null);
    setMessage("Processing the wallpaper locally...");
    try {
      const wallpaper = await processWallpaper(file);
      await saveCustomWallpaper(wallpaper);
      setWallpapers((current) => [
        ...BUILTIN_WALLPAPERS,
        wallpaper,
        ...current.filter((item) => !item.builtin)
      ]);
      onChange(appearanceFromWallpaper(
        wallpaper,
        appearance.fit,
        appearance.autoTheme,
        appearance.motionEnabled
      ));
      setMessage(
        wallpaper.type === "video"
          ? "Dynamic wallpaper saved. Its preview frame was used for theme colors."
          : "Wallpaper saved. Theme colors were sampled from the image."
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add this wallpaper.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function removeWallpaper(wallpaper: WallpaperRecord) {
    if (wallpaper.builtin) return;
    setBusy(true);
    setNotice(null);
    try {
      await deleteCustomWallpaper(wallpaper.id);
      setWallpapers((current) => current.filter((item) => item.id !== wallpaper.id));
      if (appearance.wallpaperId === wallpaper.id) {
        onChange(appearanceFromWallpaper(
          BUILTIN_WALLPAPER,
          appearance.fit,
          appearance.autoTheme,
          appearance.motionEnabled
        ));
      }
      setMessage(""); setNotice({ key: "{0} was removed from this browser.", id: wallpaper.id, name: wallpaper.name });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not remove this wallpaper.");
    } finally {
      setBusy(false);
    }
  }

  function updateFit(fit: WallpaperFit) {
    onChange({ ...appearance, fit });
  }

  return (
    <div className="appearance-settings">
      <section className="wallpaper-preview-card">
        <WallpaperSurface
          className="wallpaper-preview"
          source={appearance.wallpaperSource}
          poster={appearance.wallpaperPoster}
          type={appearance.wallpaperType}
          fit={appearance.fit}
          motionEnabled={false}
          thumbnail
        />
        <div className="wallpaper-preview-overlay">
          <div className="wallpaper-preview-bar">
            <span>Solara</span>
            <i />
            <i />
            <i />
          </div>
          <div className="wallpaper-preview-window">
            <span />
            <strong>{displayWallpaperName(appearance.wallpaperId, appearance.wallpaperName)}</strong>
            <small>{t("Desktop preview")}</small>
          </div>
        </div>
        <div className="wallpaper-preview-meta">
          <div>
            <small>{t("Current wallpaper")}</small>
            <strong>{displayWallpaperName(appearance.wallpaperId, appearance.wallpaperName)}</strong>
          </div>
          <button disabled={busy} onClick={() => inputRef.current?.click()}>
            <Icon name="plus" />{t("Add wallpaper")}</button>
        </div>
      </section>

      <div className="appearance-content">
        <section>
          <div className="section-heading">
            <div>
              <strong>{t("Wallpaper library")}</strong>
              <span>{t("Stored only in this browser")}</span>
            </div>
            <span>{t(wallpapers.length === 1 ? "{0} item" : "{0} items", { 0: wallpapers.length })}</span>
          </div>
          <div
            className={`wallpaper-library ${dragging ? "dragging" : ""}`}
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              void addWallpaper(event.dataTransfer.files[0]);
            }}
          >
            {wallpapers.map((wallpaper) => {
              const selected = wallpaper.id === appearance.wallpaperId;
              return (
                <article className={`wallpaper-tile ${selected ? "selected" : ""}`} key={wallpaper.id}>
                  <button
                    className="wallpaper-thumb"
                    onClick={() => selectWallpaper(wallpaper)}
                    aria-label={t("Use {0}", { 0: displayWallpaperName(wallpaper.id, wallpaper.name) })}
                    aria-pressed={selected}
                  >
                    <WallpaperSurface
                      source={wallpaper.dataUrl}
                      poster={wallpaper.posterUrl}
                      type={wallpaper.type}
                      fit="cover"
                      motionEnabled={false}
                      thumbnail
                    />
                    {selected && <span>{t("Active")}</span>}
                    {wallpaper.type !== "image" && (
                      <i className="wallpaper-motion-badge">
                        <Icon name="play" />
                        {wallpaper.type === "scene" ? t("Scene") : t("Video")}
                      </i>
                    )}
                  </button>
                  <div>
                    <span>
                      <strong>{displayWallpaperName(wallpaper.id, wallpaper.name)}</strong>
                      <small>
                        {wallpaper.builtin
                          ? wallpaper.type === "video" ? t("Built-in looping video") : t("Original illustration")
                          : wallpaper.type === "video" ? t("Dynamic video") : t("Static image")}
                      </small>
                    </span>
                    {!wallpaper.builtin && (
                      <button
                        className="wallpaper-delete"
                        disabled={busy}
                        onClick={() => void removeWallpaper(wallpaper)}
                        aria-label={t("Delete {0}", { 0: wallpaper.name })}
                      >
                        <Icon name="trash" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            <button className="wallpaper-drop-tile" disabled={busy} onClick={() => inputRef.current?.click()}>
              <span><Icon name="image" /></span>
              <strong>{busy ? t("Processing...") : t("Upload wallpaper")}</strong>
              <small>{t("Images up to 30 MB, MP4 or WebM up to 25 MB")}</small>
            </button>
          </div>
        </section>

        <aside className="appearance-controls">
          <div className="appearance-control-card">
            <div>
              <span className="appearance-control-icon"><Icon name="play" /></span>
              <span>
                <strong>{t("Wallpaper motion")}</strong>
                <small>{t("Play looping videos. Pauses while moving windows.")}</small>
              </span>
            </div>
            <button
              className={`switch-control ${appearance.motionEnabled ? "enabled" : ""}`}
              role="switch"
              aria-label={t("Wallpaper motion")}
              aria-checked={appearance.motionEnabled}
              onClick={() => onChange({ ...appearance, motionEnabled: !appearance.motionEnabled })}
            >
              <i />
            </button>
          </div>

          <div className="appearance-control-card">
            <div>
              <span className="appearance-control-icon"><Icon name="spark" /></span>
              <span>
                <strong>{t("Automatic theme colors")}</strong>
                <small>{t("Match highlights and panels to the selected wallpaper.")}</small>
              </span>
            </div>
            <button
              className={`switch-control ${appearance.autoTheme ? "enabled" : ""}`}
              role="switch"
              aria-label={t("Automatic theme colors")}
              aria-checked={appearance.autoTheme}
              onClick={() => onChange({ ...appearance, autoTheme: !appearance.autoTheme })}
            >
              <i />
            </button>
          </div>

          <div className="appearance-control-card stacked">
            <div>
              <span className="appearance-control-icon"><Icon name="desktop" /></span>
              <span>
                <strong>{t("Desktop fit")}</strong>
                <small>{t("Choose how the image fills the desktop.")}</small>
              </span>
            </div>
            <div className="wallpaper-fit-control">
              {(["cover", "contain"] as const).map((fit) => (
                <button
                  key={fit}
                  className={appearance.fit === fit ? "active" : ""}
                  onClick={() => updateFit(fit)}
                >
                  {fit === "cover" ? t("Fill") : t("Fit")}
                </button>
              ))}
            </div>
          </div>

          <div className="palette-card">
            <div>
              <strong>{t("Wallpaper palette")}</strong>
              <small>{appearance.autoTheme ? t("Applied across the desktop") : t("Automatic colors are paused")}</small>
            </div>
            <div className="palette-swatches">
              <i style={{ background: appearance.palette.accentDark }} />
              <i style={{ background: appearance.palette.accent }} />
              <i style={{ background: appearance.palette.accentBright }} />
            </div>
          </div>

          <div className="appearance-privacy">
            <Icon name="shield" />
            <span><strong>{t("Processed locally")}</strong><small>{t("Your wallpaper never leaves this device.")}</small></span>
          </div>
        </aside>
      </div>

      {message && <div className="appearance-message" role="status"><SystemMessage text={message} kind="status" /></div>}
      {notice && <div className="appearance-message" role="status">{t(notice.key, { 0: displayWallpaperName(notice.id, notice.name) })}</div>}
      <input
        ref={inputRef}
        className="wallpaper-file-input"
        type="file"
        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm"
        onChange={(event) => void addWallpaper(event.target.files?.[0])}
      />
    </div>
  );
}
