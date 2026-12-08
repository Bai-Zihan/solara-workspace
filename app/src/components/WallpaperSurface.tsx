import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { WallpaperFit, WallpaperType } from "../types";
import { t } from "../lib/i18n";
import { getVideoPreview, isBlankVideoPreview } from "../lib/wallpaper-preview";

function VideoThumbnail({ source, poster }: { source: string; poster: string }) {
  const [recovery, setRecovery] = useState<{ source: string; poster: string; url: string; failed: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    const recover = () => {
      setRecovery({ source, poster, url: "", failed: false });
      void getVideoPreview(source).then(url => {
        if (active) setRecovery({ source, poster, url, failed: false });
      }).catch(() => { if (active) setRecovery({ source, poster, url: "", failed: true }); });
    };
    const image = new Image();
    if (!poster || poster === source) recover();
    else {
      image.onload = () => { try { if (isBlankVideoPreview(image)) recover(); } catch { recover(); } };
      image.onerror = recover;
      image.src = poster;
    }
    return () => { active = false; image.onload = null; image.onerror = null; image.removeAttribute("src"); };
  }, [source, poster]);
  const current = recovery?.source === source && recovery.poster === poster ? recovery : null;
  if (current && !current.url) return <span className="wallpaper-thumbnail-notice">{t(current.failed ? "Preview unavailable" : "Preparing preview...")}</span>;
  return <img className="wallpaper-thumbnail-image" src={current?.url || poster || undefined} alt="" aria-hidden="true" />;
}

function WallpaperVideo({ source, poster, playing }: { source: string; poster: string; playing: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) void video.play().catch(() => undefined);
    else video.pause();
    return () => video.pause();
  }, [playing]);

  return (
    <video
      ref={videoRef}
      className={ready ? "video-ready" : ""}
      src={source}
      poster={poster}
      muted
      loop
      playsInline
      autoPlay={playing}
      preload="auto"
      disablePictureInPicture
      onLoadedData={() => setReady(true)}
      onError={() => setReady(false)}
      onCanPlay={() => {
        if (playing) void videoRef.current?.play().catch(() => undefined);
      }}
    />
  );
}

export const WallpaperSurface = memo(function WallpaperSurface({
  source,
  poster,
  type,
  fit,
  motionEnabled,
  suspended = false,
  className = "",
  thumbnail = false
}: {
  source: string;
  poster: string;
  type: WallpaperType;
  fit: WallpaperFit;
  motionEnabled: boolean;
  suspended?: boolean;
  className?: string;
  thumbnail?: boolean;
}) {
  const [pageVisible, setPageVisible] = useState(!document.hidden);
  const motionActive = motionEnabled && pageVisible && !thumbnail && !suspended;

  useEffect(() => {
    if (thumbnail || type !== "video") return;
    const updateVisibility = () => setPageVisible(!document.hidden);
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, [thumbnail, type]);

  const surfaceStyle = useMemo(() => ({
    "--wallpaper-fit": fit,
    backgroundImage: `url(${JSON.stringify(poster || source)})`
  } as CSSProperties), [fit, poster, source]);

  if (type === "video") {
    return (
      <div
        className={`wallpaper-media wallpaper-video ${motionActive ? "motion-active" : "motion-paused"} ${className}`}
        style={surfaceStyle}
      >
        {thumbnail ? <VideoThumbnail source={source} poster={poster} /> : (
          <WallpaperVideo key={source} source={source} poster={poster} playing={motionActive} />
        )}
      </div>
    );
  }

  return <div className={`wallpaper-media wallpaper-image ${className}`} style={surfaceStyle} />;
});
