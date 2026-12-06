import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm"
};

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || !size || (!match[1] && !match[2])) return null;
  const first = Number(match[1]);
  const last = Number(match[2]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return null;
  if (!match[1]) return last > 0 ? { start: Math.max(0, size - last), end: size - 1 } : null;
  const end = match[2] ? Math.min(last, size - 1) : size - 1;
  return first <= end && first < size ? { start: first, end } : null;
}

export function serveStaticFile(req, res, root) {
  let requested;
  try {
    const pathname = decodeURIComponent((req.url || "/").split("?")[0]);
    requested = path.resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
  } catch {
    res.writeHead(400).end("Invalid path");
    return;
  }
  if (requested !== root && !requested.startsWith(`${root}${path.sep}`)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  const found = existsSync(requested) && statSync(requested).isFile();
  if (!found && path.extname(requested)) {
    res.writeHead(404).end("File not found");
    return;
  }
  const candidate = found ? requested : path.join(root, "index.html");
  if (!existsSync(candidate)) {
    res.writeHead(404).end("Build not found. Run npm run build first.");
    return;
  }
  const stat = statSync(candidate);
  const etag = `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  const headers = {
    "Content-Type": CONTENT_TYPES[path.extname(candidate)] || "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
    "ETag": etag,
    "Last-Modified": stat.mtime.toUTCString()
  };
  if (req.headers["if-none-match"] === etag && !req.headers.range) {
    res.writeHead(304, headers).end();
    return;
  }
  const rangeHeader = req.headers.range;
  const range = rangeHeader && (!req.headers["if-range"] || req.headers["if-range"] === etag)
    ? parseRange(rangeHeader, stat.size)
    : undefined;
  if (range === null) {
    res.writeHead(416, { ...headers, "Content-Range": `bytes */${stat.size}` }).end();
    return;
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? stat.size - 1;
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
  res.writeHead(range ? 206 : 200, { ...headers, "Content-Length": Math.max(0, end - start + 1) });
  if (req.method === "HEAD" || !stat.size) {
    res.end();
    return;
  }
  const stream = createReadStream(candidate, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}
