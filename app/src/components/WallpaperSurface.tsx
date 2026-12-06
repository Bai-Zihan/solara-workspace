import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { WallpaperFit, WallpaperType } from "../types";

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
        {!thumbnail && (
          <WallpaperVideo key={source} source={source} poster={poster} playing={motionActive} />
        )}
      </div>
    );
  }

  return <div className={`wallpaper-media wallpaper-image ${className}`} style={surfaceStyle} />;
});
