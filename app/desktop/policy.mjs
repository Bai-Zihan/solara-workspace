export const BRIDGE_PROTOCOL = 1;

export function desktopPort(value = "4173") {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid desktop bridge port");
  return port;
}

export function isInternalUrl(value, base) {
  try {
    const url = new URL(value);
    return url.origin === base && !url.username && !url.password;
  } catch { return false; }
}

export function isAppDisplayUrl(value, base) {
  try {
    const url = new URL(value), local = new URL(base);
    return url.protocol === "ws:" && url.hostname === "127.0.0.1" && url.port === local.port && !url.username && !url.password && !url.hash
      && /^\/api\/desktop-apps\/sessions\/[0-9a-f-]{36}\/display$/.test(url.pathname)
      && [...url.searchParams.keys()].length === 1 && /^[a-f0-9]{48}$/.test(url.searchParams.get("token") || "");
  } catch { return false; }
}

export function isFileDownload(value, base) {
  if (!isInternalUrl(value, base)) return false;
  const url = new URL(value);
  return url.pathname === "/api/files/content" && url.searchParams.get("download") === "1";
}

export function isSolaraBridge(value) {
  return value?.app === "solara-workspace" && value?.protocol === BRIDGE_PROTOCOL && Number.isInteger(value?.pid);
}

export function windowBounds(saved, area) {
  const width = Math.min(area.width, Math.max(900, Number.isFinite(saved?.width) ? saved.width : 1440));
  const height = Math.min(area.height, Math.max(640, Number.isFinite(saved?.height) ? saved.height : 960));
  const x = Number.isFinite(saved?.x) ? saved.x : area.x + (area.width - width) / 2;
  const y = Number.isFinite(saved?.y) ? saved.y : area.y + (area.height - height) / 2;
  return { width: Math.round(width), height: Math.round(height),
    x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - width))),
    y: Math.round(Math.max(area.y, Math.min(y, area.y + area.height - height))) };
}
