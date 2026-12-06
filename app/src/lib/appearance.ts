import type {
  AppearanceState,
  ThemePalette,
  WallpaperFit,
  WallpaperRecord,
  WallpaperType
} from "../types";
import { t } from "./i18n";

const DATABASE_NAME = "solara-appearance";
const DATABASE_VERSION = 1;
const WALLPAPER_STORE = "wallpapers";
const PREFERENCE_KEY = "solara.appearance.v1";
const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_EDGE = 2560;

export const DEFAULT_PALETTE: ThemePalette = {
  accent: "#74558d",
  accentDark: "#573b73",
  accentBright: "#a184b8",
  accentRgb: "116, 85, 141",
  panelTintRgb: "35, 25, 43",
  isLightWallpaper: false
};

export const BUILTIN_WALLPAPER: WallpaperRecord = {
  id: "solara-default",
  name: "Solara Coast Enhanced (1080p)",
  dataUrl: "/wallpapers/solara-coast-loop-hd-v3.mp4",
  posterUrl: "/solara-wallpaper.png",
  type: "video",
  createdAt: 0,
  palette: DEFAULT_PALETTE,
  builtin: true
};

export const ORIGINAL_WALLPAPER: WallpaperRecord = {
  ...BUILTIN_WALLPAPER,
  id: "solara-original-static",
  name: "Solara Coast Original",
  dataUrl: "/solara-wallpaper.png",
  type: "image"
};

export const SMOOTH_WALLPAPER: WallpaperRecord = {
  ...BUILTIN_WALLPAPER,
  id: "solara-smooth",
  name: "Solara Coast Smooth (720p)",
  dataUrl: "/wallpapers/solara-coast-loop-slow-v2.mp4"
};

export const BUILTIN_WALLPAPERS = [BUILTIN_WALLPAPER, SMOOTH_WALLPAPER, ORIGINAL_WALLPAPER];

export function displayWallpaperName(id: string, name: string) {
  const builtin = BUILTIN_WALLPAPERS.find(item => item.id === id);
  return builtin ? t(builtin.name) : name;
}

export const DEFAULT_APPEARANCE: AppearanceState = {
  wallpaperId: BUILTIN_WALLPAPER.id,
  wallpaperName: BUILTIN_WALLPAPER.name,
  wallpaperSource: BUILTIN_WALLPAPER.dataUrl,
  wallpaperPoster: BUILTIN_WALLPAPER.posterUrl,
  wallpaperType: BUILTIN_WALLPAPER.type,
  fit: "cover",
  autoTheme: true,
  motionEnabled: true,
  palette: BUILTIN_WALLPAPER.palette
};

interface AppearancePreference {
  wallpaperId: string;
  fit: WallpaperFit;
  autoTheme: boolean;
  motionEnabled: boolean;
}

function normalizeWallpaper(record: WallpaperRecord): WallpaperRecord {
  const type: WallpaperType = record.type === "video" ? "video" : "image";
  return {
    ...record,
    type,
    posterUrl: record.posterUrl || record.dataUrl
  };
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(WALLPAPER_STORE)) {
        database.createObjectStore(WALLPAPER_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the wallpaper library."));
  });
}

function runStoreRequest<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
) {
  return openDatabase().then((database) => new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(WALLPAPER_STORE, mode);
    const request = operation(transaction.objectStore(WALLPAPER_STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Wallpaper storage request failed."));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Wallpaper storage transaction failed."));
    };
  }));
}

export async function listCustomWallpapers() {
  const records = await runStoreRequest<WallpaperRecord[]>("readonly", (store) => store.getAll());
  return records
    .map(normalizeWallpaper)
    .sort((left, right) => right.createdAt - left.createdAt);
}

export function saveCustomWallpaper(record: WallpaperRecord) {
  return runStoreRequest<IDBValidKey>("readwrite", (store) => store.put(record));
}

export function deleteCustomWallpaper(id: string) {
  return runStoreRequest<undefined>("readwrite", (store) => store.delete(id));
}

async function getCustomWallpaper(id: string) {
  return runStoreRequest<WallpaperRecord | undefined>("readonly", (store) => store.get(id));
}

function readPreference(): AppearancePreference | null {
  try {
    const value = window.localStorage.getItem(PREFERENCE_KEY);
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<AppearancePreference>;
    if (
      typeof parsed.wallpaperId !== "string"
      || (parsed.fit !== "cover" && parsed.fit !== "contain")
      || typeof parsed.autoTheme !== "boolean"
    ) return null;
    return {
      wallpaperId: parsed.wallpaperId,
      fit: parsed.fit,
      autoTheme: parsed.autoTheme,
      motionEnabled: typeof parsed.motionEnabled === "boolean" ? parsed.motionEnabled : true
    };
  } catch {
    return null;
  }
}

export function saveAppearancePreference(appearance: AppearanceState) {
  const preference: AppearancePreference = {
    wallpaperId: appearance.wallpaperId,
    fit: appearance.fit,
    autoTheme: appearance.autoTheme,
    motionEnabled: appearance.motionEnabled
  };
  window.localStorage.setItem(PREFERENCE_KEY, JSON.stringify(preference));
}

export async function loadAppearance(): Promise<AppearanceState> {
  const preference = readPreference();
  if (!preference) return DEFAULT_APPEARANCE;

  const record = BUILTIN_WALLPAPERS.find((item) => item.id === preference.wallpaperId)
    ?? await getCustomWallpaper(preference.wallpaperId)
      .then((value) => value && normalizeWallpaper(value))
      .catch(() => undefined);

  if (!record) return DEFAULT_APPEARANCE;
  return appearanceFromWallpaper(
    record,
    preference.fit,
    preference.autoTheme,
    preference.motionEnabled
  );
}

export function appearanceFromWallpaper(
  wallpaper: WallpaperRecord,
  fit: WallpaperFit,
  autoTheme: boolean,
  motionEnabled = true
): AppearanceState {
  const normalized = normalizeWallpaper(wallpaper);
  return {
    wallpaperId: normalized.id,
    wallpaperName: normalized.name,
    wallpaperSource: normalized.dataUrl,
    wallpaperPoster: normalized.posterUrl,
    wallpaperType: normalized.type,
    fit,
    autoTheme,
    motionEnabled,
    palette: normalized.palette
  };
}

export function applyAppearanceVariables(appearance: AppearanceState) {
  const palette = appearance.autoTheme ? appearance.palette : DEFAULT_PALETTE;
  const root = document.documentElement;
  root.style.setProperty("--accent", palette.accent);
  root.style.setProperty("--accent-dark", palette.accentDark);
  root.style.setProperty("--accent-bright", palette.accentBright);
  root.style.setProperty("--accent-rgb", palette.accentRgb);
  root.style.setProperty("--panel-tint-rgb", palette.panelTintRgb);
  root.style.setProperty("--purple", palette.accentDark);
  root.style.setProperty("--violet", palette.accent);
  root.dataset.wallpaperTone = palette.isLightWallpaper ? "light" : "dark";
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function rgbToHsl(red: number, green: number, blue: number) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const maximum = Math.max(r, g, b);
  const minimum = Math.min(r, g, b);
  const delta = maximum - minimum;
  let hue = 0;

  if (delta) {
    if (maximum === r) hue = ((g - b) / delta) % 6;
    else if (maximum === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }

  const lightness = (maximum + minimum) / 2;
  const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
  return { hue, saturation, lightness };
}

function hueToRgb(p: number, q: number, t: number) {
  let channel = t;
  if (channel < 0) channel += 1;
  if (channel > 1) channel -= 1;
  if (channel < 1 / 6) return p + (q - p) * 6 * channel;
  if (channel < 1 / 2) return q;
  if (channel < 2 / 3) return p + (q - p) * (2 / 3 - channel) * 6;
  return p;
}

function hslToRgb(hue: number, saturation: number, lightness: number) {
  if (!saturation) {
    const value = Math.round(lightness * 255);
    return [value, value, value] as const;
  }

  const normalizedHue = hue / 360;
  const q = lightness < 0.5
    ? lightness * (1 + saturation)
    : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;
  return [
    Math.round(hueToRgb(p, q, normalizedHue + 1 / 3) * 255),
    Math.round(hueToRgb(p, q, normalizedHue) * 255),
    Math.round(hueToRgb(p, q, normalizedHue - 1 / 3) * 255)
  ] as const;
}

function toHex(red: number, green: number, blue: number) {
  return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function analyzePalette(canvas: HTMLCanvasElement): ThemePalette {
  const sample = document.createElement("canvas");
  sample.width = 72;
  sample.height = 72;
  const context = sample.getContext("2d", { willReadFrequently: true });
  if (!context) return DEFAULT_PALETTE;
  context.drawImage(canvas, 0, 0, sample.width, sample.height);

  const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
  let redTotal = 0;
  let greenTotal = 0;
  let blueTotal = 0;
  let weightTotal = 0;
  let luminanceTotal = 0;
  let pixelCount = 0;

  for (let index = 0; index < pixels.length; index += 16) {
    const alpha = pixels[index + 3] / 255;
    if (alpha < 0.5) continue;
    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    const saturation = maximum ? (maximum - minimum) / maximum : 0;
    const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
    const usable = luminance > 0.08 && luminance < 0.94;
    const weight = usable ? 0.45 + saturation * 1.9 : 0.08;
    redTotal += red * weight;
    greenTotal += green * weight;
    blueTotal += blue * weight;
    weightTotal += weight;
    luminanceTotal += luminance;
    pixelCount += 1;
  }

  if (!weightTotal || !pixelCount) return DEFAULT_PALETTE;
  const averageRed = redTotal / weightTotal;
  const averageGreen = greenTotal / weightTotal;
  const averageBlue = blueTotal / weightTotal;
  const source = rgbToHsl(averageRed, averageGreen, averageBlue);
  const hue = source.saturation < 0.08 ? 220 : source.hue;
  const saturation = source.saturation < 0.08
    ? 0.2
    : clamp(source.saturation * 1.08, 0.34, 0.66);
  const accentRgb = hslToRgb(hue, saturation, 0.49);
  const accentDarkRgb = hslToRgb(hue, clamp(saturation * 0.9, 0.25, 0.58), 0.31);
  const accentBrightRgb = hslToRgb(hue, clamp(saturation * 0.78, 0.25, 0.58), 0.66);
  const panelTintRgb = hslToRgb(hue, clamp(saturation * 0.45, 0.12, 0.28), 0.13);

  return {
    accent: toHex(...accentRgb),
    accentDark: toHex(...accentDarkRgb),
    accentBright: toHex(...accentBrightRgb),
    accentRgb: accentRgb.join(", "),
    panelTintRgb: panelTintRgb.join(", "),
    isLightWallpaper: luminanceTotal / pixelCount > 0.58
  };
}

function canvasToDataUrl(canvas: HTMLCanvasElement) {
  return new Promise<string>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Could not encode this image."));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error("Could not read the processed image."));
      reader.readAsDataURL(blob);
    }, "image/webp", 0.88);
  });
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read this file."));
    reader.readAsDataURL(file);
  });
}

async function processImageWallpaper(file: File): Promise<WallpaperRecord> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("Wallpaper files must be smaller than 30 MB.");

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Canvas image processing is unavailable.");
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const palette = analyzePalette(canvas);
  const dataUrl = await canvasToDataUrl(canvas);
  return {
    id: `wallpaper-${crypto.randomUUID()}`,
    name: file.name.replace(/\.[^.]+$/, "") || "Custom wallpaper",
    dataUrl,
    posterUrl: dataUrl,
    type: "image",
    createdAt: Date.now(),
    palette
  };
}

function waitForVideoEvent(
  video: HTMLVideoElement,
  events: string[],
  timeoutMs: number,
  errorMessage: string
) {
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      window.clearTimeout(timer);
      events.forEach((event) => video.removeEventListener(event, finish));
      video.removeEventListener("error", fail);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("This video could not be decoded."));
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(errorMessage));
    }, timeoutMs);
    events.forEach((event) => video.addEventListener(event, finish, { once: true }));
    video.addEventListener("error", fail, { once: true });
  });
}

async function processVideoWallpaper(file: File): Promise<WallpaperRecord> {
  if (!["video/mp4", "video/webm"].includes(file.type)) {
    throw new Error("Dynamic wallpapers support MP4 and WebM video.");
  }
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error("Dynamic wallpaper videos must be smaller than 25 MB.");
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";
  video.src = objectUrl;
  video.style.position = "fixed";
  video.style.width = "1px";
  video.style.height = "1px";
  video.style.opacity = "0";
  video.style.pointerEvents = "none";
  document.body.append(video);

  try {
    const metadataReady = waitForVideoEvent(
      video,
      ["loadedmetadata"],
      8_000,
      "Timed out while reading the video metadata."
    );
    video.load();
    await metadataReady;
    if (!video.videoWidth || !video.videoHeight) throw new Error("The video has no usable frame.");

    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      const frameReady = waitForVideoEvent(
        video,
        ["loadeddata", "canplay", "seeked"],
        8_000,
        "Timed out while decoding the video preview frame."
      );
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      video.currentTime = duration > 0.1 ? Math.min(0.35, duration * 0.08) : 0;
      await frameReady;
    }

    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas video processing is unavailable.");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const posterUrl = await canvasToDataUrl(canvas);
    const dataUrl = await readFileAsDataUrl(file);
    return {
      id: `wallpaper-${crypto.randomUUID()}`,
      name: file.name.replace(/\.[^.]+$/, "") || "Dynamic wallpaper",
      dataUrl,
      posterUrl,
      type: "video",
      createdAt: Date.now(),
      palette: analyzePalette(canvas)
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
    video.removeAttribute("src");
    video.remove();
  }
}

export async function processWallpaper(file: File): Promise<WallpaperRecord> {
  if (file.type.startsWith("image/")) return processImageWallpaper(file);
  if (file.type.startsWith("video/")) return processVideoWallpaper(file);
  throw new Error("Choose a PNG, JPEG, WebP, MP4, or WebM file.");
}
