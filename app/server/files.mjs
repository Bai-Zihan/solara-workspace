import { readFileSync } from "node:fs";
import { callLinuxHelper, spawnLinuxHelper } from "./runtime.mjs";

const source = readFileSync(new URL("./linux_files.py", import.meta.url), "utf8");

export function callFiles(distro, action, options = {}, settings = {}) {
  return callLinuxHelper(distro, action, options, source, settings);
}

function streamFile(req, res, distro, options, json) {
  const child = spawnLinuxHelper(distro, "stream", {
    ...options, range: req.headers.range, etag: req.headers["if-none-match"], head: req.method === "HEAD"
  }, source);
  child.stdin.end();
  let pending = Buffer.alloc(0);
  let headerReceived = false;
  const fail = error => {
    clearTimeout(timer);
    child.kill();
    if (!res.headersSent) json(res, 400, { error: error.message });
    else if (!res.writableEnded) res.destroy(error);
  };
  const timer = setTimeout(() => fail(new Error("File preview did not respond")), 20_000);
  child.stderr.on("data", () => {});
  child.on("error", fail);
  res.on("close", () => { clearTimeout(timer); child.kill(); });
  child.on("close", code => {
    if (!headerReceived) fail(new Error("Unable to read this Linux file"));
    else if (code && !res.writableEnded) res.destroy();
  });
  const receive = chunk => {
    pending = Buffer.concat([pending, chunk]);
    const end = pending.indexOf(10);
    if (end < 0) {
      if (pending.length > 16384) fail(new Error("Invalid file response"));
      return;
    }
    child.stdout.pause();
    child.stdout.off("data", receive);
    clearTimeout(timer);
    try {
      const meta = JSON.parse(pending.subarray(0, end).toString("utf8"));
      if (meta.type !== "file") throw new Error(meta.error || "Unable to read file");
      headerReceived = true;
      const headers = {
        "Cache-Control": "private, no-cache", "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN",
        "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:;"
      };
      if (meta.status === 416) {
        res.writeHead(416, { ...headers, "Content-Range": `bytes */${meta.size}` });
        res.end();
        return;
      }
      headers.ETag = meta.etag;
      if (meta.status === 304) { res.writeHead(304, headers); res.end(); return; }
      headers["Content-Type"] = meta.mime;
      headers["Content-Length"] = Math.max(0, meta.end - meta.start + 1);
      const attachment = options.download || meta.mime === "application/octet-stream";
      headers["Content-Disposition"] = `${attachment ? "attachment" : "inline"}; filename*=UTF-8''${meta.filename}`;
      if (meta.status === 206) headers["Content-Range"] = `bytes ${meta.start}-${meta.end}/${meta.size}`;
      res.writeHead(meta.status, headers);
      if (req.method === "HEAD") { res.end(); return; }
      const remainder = pending.subarray(end + 1);
      pending = Buffer.alloc(0);
      const pipe = () => child.stdout.pipe(res);
      if (remainder.length && !res.write(remainder)) res.once("drain", pipe);
      else pipe();
    } catch (error) { fail(error); }
  };
  child.stdout.on("data", receive);
}

export function createFilesRouter({ getDistro, readBody, json, testHome }) {
  return async (req, res, url) => {
    if (!/^\/api\/files(?:\/|$)/.test(url.pathname)) return false;
    try {
      const read = req.method === "GET" || req.method === "HEAD";
      const body = read ? {} : JSON.parse(await readBody(req, url.pathname === "/api/files/write" ? 4 * 1024 * 1024 : undefined) || "{}");
      const distro = await getDistro(read ? url.searchParams.get("distro") : body.distro);
      const options = testHome ? { testHome } : {};
      if (url.pathname === "/api/files/desktop") {
        if (!read && (req.method !== "POST" || Object.keys(body).some(key => key !== "distro"))) throw new Error("Invalid desktop directory request.");
        if (req.method !== "GET" && req.method !== "POST") throw new Error("Unsupported request");
        json(res, 200, { ...await callFiles(distro, read ? "list" : "ensure-desktop", { ...options, path: "desktop:" }), distro });
        return true;
      }
      if (read) {
        options.path = url.searchParams.get("path") || "~";
        if (url.pathname === "/api/files/content") {
          streamFile(req, res, distro, { ...options, download: url.searchParams.get("download") === "1" }, json);
          return true;
        }
        if (req.method !== "GET") throw new Error("Unsupported request");
        const action = url.pathname === "/api/files" ? "list" : url.pathname === "/api/files/info" ? "info" : null;
        if (!action) throw new Error("Unknown file endpoint");
        json(res, 200, { ...await callFiles(distro, action, options), distro });
      } else {
        if (req.method !== "POST") throw new Error("Unsupported request");
        for (const key of ["path", "action", "name", "items", "identity", "destination", "content", "version", "ids", "revision", "confirmed"]) {
          if (Object.hasOwn(body, key)) options[key] = body[key];
        }
        const action = { "/api/files/action": "action", "/api/files/trash": "trash-action", "/api/files/open": "open", "/api/files/write": "write" }[url.pathname];
        if (!action) throw new Error("Unknown file endpoint");
        const result = await callFiles(distro, action, options, { timeoutMs: ["action", "trash-action"].includes(action) ? 0 : 30_000 });
        json(res, 200, result);
      }
    } catch (error) { json(res, 400, { error: error.message }); }
    return true;
  };
}
