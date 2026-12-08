const pending = new Map<string, Promise<string>>();

export function isBlankVideoPreview(image: CanvasImageSource) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 24;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas video processing is unavailable.");
  context.drawImage(image, 0, 0, 24, 24);
  const pixels = context.getImageData(0, 0, 24, 24).data;
  let maximum = 0, total = 0, alpha = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    maximum = Math.max(maximum, pixels[index], pixels[index + 1], pixels[index + 2]);
    total += pixels[index] + pixels[index + 1] + pixels[index + 2];
    alpha += pixels[index + 3];
  }
  return alpha === 0 || maximum <= 8 && total / (24 * 24 * 3) <= 2;
}

function captureFrame(video: HTMLVideoElement) {
  if (!video.videoWidth || !video.videoHeight) throw new Error("The video has no usable frame.");
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas video processing is unavailable.");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  if (isBlankVideoPreview(canvas)) return null;
  return canvas.toDataURL("image/webp", 0.85);
}

function waitForMedia(video: HTMLVideoElement, event: "loadedmetadata" | "loadeddata" | "seeked", deadline: number, action: () => void) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => { window.clearTimeout(timer); video.removeEventListener(event, finish); video.removeEventListener("error", fail); };
    const finish = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error("This video could not be decoded.")); };
    const timer = window.setTimeout(fail, Math.max(1, deadline - performance.now()));
    video.addEventListener(event, finish, { once: true });
    video.addEventListener("error", fail, { once: true });
    try { action(); } catch { fail(); }
  });
}

async function readPreview(source: string) {
  // Reuse the desktop's decoded frame before opening another decoder.
  const playing = Array.from(document.querySelectorAll("video")).find(video =>
    (video.currentSrc === source || video.getAttribute("src") === source) && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
  if (playing) {
    const frame = captureFrame(playing);
    if (frame) return frame;
  }

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const deadline = performance.now() + 8_000;
  try {
    await waitForMedia(video, "loadedmetadata", deadline, () => {
      video.src = source;
      video.load();
    });
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const times = duration ? [Math.min(0.35, duration * 0.08), Math.min(1, duration * 0.2), duration * 0.35, duration * 0.65] : [0, 0.35, 1, 2];
    for (const time of new Set(times)) {
      if (Math.abs(video.currentTime - time) > 0.001) await waitForMedia(video, "seeked", deadline, () => { video.currentTime = time; });
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await waitForMedia(video, "loadeddata", deadline, () => {});
      const frame = captureFrame(video);
      if (frame) return frame;
    }
    throw new Error("The video has no usable frame.");
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

export function getVideoPreview(source: string) {
  const existing = pending.get(source);
  if (existing) return existing;
  const request = Promise.resolve().then(() => readPreview(source)).finally(() => pending.delete(source));
  pending.set(source, request);
  return request;
}
