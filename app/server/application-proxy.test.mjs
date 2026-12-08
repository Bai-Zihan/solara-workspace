import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { ApplicationProxy, localApplicationProxy, readWindowsApplicationProxy, windowsApplicationProxy } from "./application-proxy.mjs";

test("Windows proxy inheritance accepts only a credential-free local HTTP proxy shared by HTTP and HTTPS", () => {
  for (const server of ["127.0.0.1:7897", "http://localhost:7897", "http=127.0.0.1:7897;https=localhost:7897"])
    assert.deepEqual(windowsApplicationProxy({ enabled: true, server }), { host: "127.0.0.1", port: 7897 });
  assert.deepEqual(windowsApplicationProxy({ enabled: true, server: "127.0.0.1:80" }), { host: "127.0.0.1", port: 80 });
  assert.deepEqual(localApplicationProxy({ host: "::1", port: 7897 }), { host: "::1", port: 7897 });
  for (const settings of [null, { enabled: false, server: "127.0.0.1:7897" }, { enabled: true, pac: true, server: "127.0.0.1:7897" },
    ...["http://user:password@127.0.0.1:7897", "remote.example:7897", "socks5://127.0.0.1:7897", "http=127.0.0.1:7897", "http=127.0.0.1:7897;https=127.0.0.1:7898", "127.0.0.1:70000", "http://127.0.0.1:7897/path"].map(server => ({ enabled: true, server }))])
    assert.equal(windowsApplicationProxy(settings), null);
  for (const value of [{ host: "127.0.0.1", port: "7897" }, { host: "remote", port: 80 }, { host: "127.0.0.1", port: 80, password: "secret" }, []]) assert.equal(localApplicationProxy(value), null);
});

test("proxy settings are read afresh with a bounded hidden fixed command, never changed or taken from a renderer", async () => {
  let calls = 0;
  const run = async (file, args, settings) => {
    calls++; assert.match(file, /WindowsPowerShell[\\/]v1\.0[\\/]powershell\.exe$/);
    assert.ok(args.includes("-NonInteractive")); assert.ok(args.includes("-NoProfile"));
    assert.match(args.at(-1), /Get-ItemProperty -LiteralPath/); assert.doesNotMatch(args.at(-1), /Set-ItemProperty|ProxyOverride|password/i);
    assert.equal(settings.windowsHide, true); assert.equal(settings.timeout, 4000);
    return { stdout: JSON.stringify({ enabled: calls === 1, server: "127.0.0.1:7897", pac: false }) };
  };
  assert.equal((await readWindowsApplicationProxy({ platform: "win32", run })).port, 7897);
  assert.equal(await readWindowsApplicationProxy({ platform: "win32", run }), null);
  assert.equal(await readWindowsApplicationProxy({ platform: "linux", run }), null); assert.equal(calls, 2);
  assert.equal(await readWindowsApplicationProxy({ platform: "win32", run: async () => { throw new Error("private diagnostics"); } }), null);
});

function fixture(t, settings = {}) {
  const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough();
  const sent = [], sockets = [], connections = [];
  child.stdin.on("data", chunk => { for (const line of chunk.toString().trim().split("\n")) sent.push(JSON.parse(line)); });
  const proxy = new ApplicationProxy("Ubuntu", { host: "127.0.0.1", port: 7897 }, {
    spawn: (distro, action, options, source) => { assert.equal(distro, "Ubuntu"); assert.equal(action, "proxy"); assert.deepEqual(options, {}); assert.match(source, /listener.bind\(\("127.0.0.1", 0\)\)/); return child; },
    connect: options => {
      connections.push(options);
      const socket = new EventEmitter(); Object.assign(socket, { writableLength: 0, writes: [], paused: false,
        setTimeout() {}, setNoDelay() {}, pause() { this.paused = true; }, resume() { this.paused = false; },
        write(data, callback) { this.writes.push(data); callback?.(); return true; }, end() { this.ended = true; },
        destroy() { if (!this.destroyed) { this.destroyed = true; this.emit("close"); } }
      }); sockets.push(socket); return socket;
    }, ...settings
  });
  const receive = frame => child.stdout.write(JSON.stringify(frame) + "\n");
  t.after(() => proxy.dispose());
  return { proxy, child, sent, sockets, connections, receive };
}

test("the relay forwards binary bytes only to the configured Windows proxy and preserves half-close", async t => {
  const f = fixture(t); f.receive({ event: "ready", port: 40001 }); await f.proxy.ready;
  f.receive({ event: "open", id: 1 }); f.sockets[0].emit("connect");
  assert.deepEqual(f.connections, [{ host: "127.0.0.1", port: 7897, allowHalfOpen: true }]);
  const data = Buffer.from([0, 10, 13, 128, 255]); f.receive({ event: "data", id: 1, data: data.toString("base64") });
  assert.deepEqual(f.sockets[0].writes[0], data); assert.ok(f.sent.some(frame => frame.event === "credit" && frame.bytes === data.length));
  f.sockets[0].emit("data", data); assert.deepEqual(Buffer.from(f.sent.find(frame => frame.event === "data").data, "base64"), data);
  f.receive({ event: "end", id: 1 }); assert.equal(f.sockets[0].ended, true); assert.equal(f.sockets[0].destroyed, undefined);
});

test("response flow control waits for consumer credit and bounds concurrent connections", async t => {
  const f = fixture(t); f.receive({ event: "ready", port: 40001 }); await f.proxy.ready;
  f.receive({ event: "open", id: 1 }); const socket = f.sockets[0]; socket.emit("connect");
  socket.emit("data", Buffer.alloc(128 * 1024)); assert.equal(socket.paused, true);
  f.receive({ event: "credit", id: 1, bytes: 128 * 1024 }); assert.equal(socket.paused, false);
  for (let id = 2; id <= 65; id++) f.receive({ event: "open", id });
  assert.equal(f.connections.length, 64); assert.ok(f.sent.some(frame => frame.event === "close" && frame.id === 65));
});

test("malformed frames and startup failures close the relay without exposing raw diagnostics", async t => {
  const f = fixture(t); f.receive({ event: "ready", port: 40001 }); await f.proxy.ready; f.receive({ event: "open", id: 1 });
  f.receive({ event: "data", id: 1, data: "invalid base64 credentials" }); assert.equal(f.proxy.closed, true); assert.equal(f.sockets[0].destroyed, true);
  const failed = fixture(t, { startupMs: 5 }); const rejection = assert.rejects(failed.proxy.ready, /application network connection could not start/);
  failed.child.emit("error", new Error("raw proxy password should stay private")); await rejection;
  assert.equal(failed.proxy.closed, true);
});
