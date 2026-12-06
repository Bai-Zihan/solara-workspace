import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";
import { TerminalSessions, checkRuntimeRequest } from "./runtime.mjs";

function fixture(historyBytes) {
  const children = [];
  const terminals = new TerminalSessions({ historyBytes, spawnBridge() {
    const child = new EventEmitter();
    Object.assign(child, { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill() {} });
    children.push(child);
    queueMicrotask(() => child.stdout.write(JSON.stringify({ type: "ready", pid: 42, cwd: "/home/test" }) + "\n"));
    return child;
  } });
  return { terminals, children };
}

test("terminal creation is idempotent and input/resize reach the same shell", async () => {
  const { terminals, children } = fixture();
  const [one, two] = await Promise.all([
    terminals.create({ clientKey: "same-window", distro: "Ubuntu" }),
    terminals.create({ clientKey: "same-window", distro: "Ubuntu" })
  ]);
  assert.equal(one.id, two.id);
  assert.equal(children.length, 1);
  const commands = [];
  children[0].stdin.on("data", chunk => commands.push(JSON.parse(chunk)));
  terminals.input(one.id, "export NAME=Solara\r");
  terminals.resize(one.id, 90, 24);
  assert.equal(Buffer.from(commands[0].data, "base64").toString(), "export NAME=Solara\r");
  assert.deepEqual(commands[1], { type: "resize", cols: 90, rows: 24 });
  assert.throws(() => terminals.resize(one.id, 0, 20), /dimensions/);
});

test("disconnecting a viewer does not end its terminal; reconnect replays only missing events", async () => {
  const { terminals, children } = fixture();
  const session = await terminals.create({ clientKey: "viewer", distro: "Ubuntu" });
  const first = [];
  const unsubscribe = terminals.subscribe(session.id, 0, message => first.push(message));
  children[0].stdout.write(JSON.stringify({ type: "data", data: "aGVsbG8=" }) + "\n");
  const after = first.at(-1).seq;
  unsubscribe();
  assert.equal(terminals.get(session.id).state, "running");
  children[0].stdout.write(JSON.stringify({ type: "cwd", cwd: "/tmp" }) + "\n");
  const replay = [];
  terminals.subscribe(session.id, after, message => replay.push(message))();
  assert.equal(replay.filter(item => item.type === "data").length, 0);
  assert.equal(replay.at(-1).cwd, "/tmp");
  assert.equal(terminals.get(session.id).cwd, "/tmp");
});

test("large terminal output trims replay history instead of killing the shell", async () => {
  const { terminals, children } = fixture(600);
  const session = await terminals.create({ clientKey: "history", distro: "Ubuntu" });
  for (let index = 0; index < 20; index++) children[0].stdout.write(JSON.stringify({ type: "data", data: "x".repeat(100) }) + "\n");
  assert.equal(terminals.get(session.id).state, "running");
  assert.ok(terminals.get(session.id).bytes <= 600);
  const replay = [];
  terminals.subscribe(session.id, 0, message => replay.push(message))();
  assert.ok(replay.some(message => message.type === "reset"));
});

test("ending a terminal is explicit and rejects subsequent input", async () => {
  const { terminals, children } = fixture();
  const session = await terminals.create({ clientKey: "end", distro: "Ubuntu" });
  const messages = [];
  children[0].stdin.on("data", chunk => messages.push(JSON.parse(chunk)));
  terminals.end(session.id);
  assert.equal(messages.at(-1).type, "end");
  assert.throws(() => terminals.input(session.id, "oops"), /not running/);
  children[0].stdout.write(JSON.stringify({ type: "exit", code: 0 }) + "\n");
  assert.equal(terminals.get(session.id).state, "exited");
});

test("shell-command injection is blocked while a foreground program owns the PTY", async () => {
  const { terminals, children } = fixture();
  const session = await terminals.create({ clientKey: "foreground", distro: "Ubuntu" });
  children[0].stdout.write(JSON.stringify({ type: "foreground", busy: true }) + "\n");
  assert.throws(() => terminals.input(session.id, "rm example", "utf8", true), /foreground program/);
  assert.doesNotThrow(() => terminals.input(session.id, "\x03"));
});

test("runtime controls reject foreign origins and form submissions", () => {
  assert.throws(() => checkRuntimeRequest({ method: "POST", headers: { origin: "https://untrusted.example", "content-type": "application/json" } }, 4173), /origin/);
  assert.throws(() => checkRuntimeRequest({ method: "POST", headers: { "content-type": "text/plain" } }, 4173), /JSON/);
  assert.doesNotThrow(() => checkRuntimeRequest({ method: "POST", headers: { origin: "http://127.0.0.1:4173", "content-type": "application/json" } }, 4173));
});
