import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { TerminalSessions, callLinuxRuntime } from "./runtime.mjs";

const enabled = process.env.SOLARA_TEST_WSL === "1";
const distro = process.env.SOLARA_TEST_DISTRO || "Ubuntu";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(condition, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await condition();
    if (result) return result;
    await delay(100);
  }
  throw new Error("Timed out waiting for the real WSL runtime");
}
async function stateFixture(t) {
  const parent = path.resolve("work");
  const root = path.join(parent, "runtime-test-" + randomUUID());
  await mkdir(root, { recursive: true });
  t.after(async () => {
    if (!path.resolve(root).startsWith(parent + path.sep)) throw new Error("Unsafe test cleanup path");
    await rm(root, { recursive: true, force: true });
  });
  return { stateDirectory: root.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_, drive) => `/mnt/${drive.toLowerCase()}`) };
}

test("real WSL PTY keeps exports/cwd, supports REPL, Ctrl+C, resizing and large output", { skip: !enabled, timeout: 60000 }, async t => {
  const terminals = new TerminalSessions();
  t.after(() => terminals.dispose());
  const state = await stateFixture(t);
  const session = await terminals.create({ clientKey: randomUUID(), distro, cwd: "~" });
  let output = "";
  const unsubscribe = terminals.subscribe(session.id, 0, event => {
    if (event.type === "data") output += Buffer.from(event.data, "base64").toString();
  });
  t.after(unsubscribe);
  terminals.input(session.id, "unset HISTFILE; history -c\r");
  terminals.input(session.id, "export SOLARA_TEST_VALUE=persistent; cd /tmp\r");
  terminals.input(session.id, "printf 'TOKEN:%s\\n' \"$SOLARA_TEST_VALUE\"; printf 'DIRECTORY:%s\\n' \"$PWD\"; [ -t 0 ] && [ -t 1 ] && printf '%s%s\\n' REAL_ PTY\r");
  await until(() => output.includes("TOKEN:persistent") && output.includes("DIRECTORY:/tmp") && output.includes("REAL_PTY"));
  terminals.resize(session.id, 77, 21);
  terminals.input(session.id, "stty size\r");
  await until(() => output.includes("21 77"));
  terminals.input(session.id, "python3 -q\r");
  await until(() => output.includes(">>>"));
  await until(() => terminals.get(session.id).foregroundBusy);
  assert.throws(() => terminals.input(session.id, "echo should-not-enter-python\r", "utf8", true), /foreground program/);
  terminals.input(session.id, "name = input('Name: ')\rAda\rprint('WELCOME_' + name)\rexit()\r");
  await until(() => output.includes("WELCOME_Ada"));
  terminals.input(session.id, "printf '%s%s\\n' START_ WAIT; sleep 30\r");
  await until(() => output.includes("START_WAIT"));
  terminals.input(session.id, "\x03");
  terminals.input(session.id, "printf '%s%s\\n' AFTER_ INTERRUPT\r");
  await until(() => output.includes("AFTER_INTERRUPT"));
  const environment = state.stateDirectory + "/environment";
  terminals.input(session.id, `python3 -m venv --without-pip '${environment}'\rsource '${environment}/bin/activate'\r`);
  terminals.input(session.id, "printf 'VIRTUAL_ENV:%s\\n' \"$VIRTUAL_ENV\"\r");
  await until(() => output.includes("VIRTUAL_ENV:" + environment));
  terminals.input(session.id, "python3 -c \"import sys; print('PREFIX:' + sys.prefix)\"\r");
  await until(() => output.includes("PREFIX:" + environment));
  terminals.input(session.id, "python3 -c \"import sys; sys.stdout.write('z'*600000); print('BULK_'+'DONE')\"\r");
  await until(() => output.includes("BULK_DONE"));
  assert.equal(terminals.get(session.id).state, "running");
  const marker = "solara-hangup-" + randomUUID();
  terminals.input(session.id, `python3 -c "import signal,time; signal.signal(signal.SIGHUP,signal.SIG_IGN); print('HANGUP_'+'READY',flush=True); time.sleep(60)" '${marker}'\r`);
  await until(() => output.includes("HANGUP_READY"));
  const owned = (await callLinuxRuntime(distro, "processes")).find(item => item.command.includes(marker));
  assert.ok(owned);
  t.after(async () => { await callLinuxRuntime(distro, "process-signal", { pid: owned.pid, identity: owned.identity, signal: "KILL" }).catch(() => {}); });
  terminals.end(session.id);
  await until(() => terminals.get(session.id).state === "exited");
  await until(async () => !(await callLinuxRuntime(distro, "processes")).some(item => item.pid === owned.pid && !["Z", "X"].includes(item.state)));
});

test("detached jobs persist across runtime clients; logs, exit codes, process identity and group cancellation work", { skip: !enabled, timeout: 60000 }, async t => {
  const state = await stateFixture(t);
  const call = (action, options = {}) => callLinuxRuntime(distro, action, { ...options, ...state });
  const complete = await call("job-start", { title: "Solara smoke", cwd: "/tmp", command: "printf 'detached-log\\n'; sleep 1; exit 7" });
  const result = await until(async () => {
    const item = await call("job-log", { id: complete.id });
    return item.job.state === "failed" ? item : null;
  });
  assert.equal(result.job.exitCode, 7);
  assert.ok(result.text.includes("detached-log"));
  const long = await call("job-start", { cwd: "/tmp", command: "sleep 600 & wait" });
  let job;
  try {
    job = await until(async () => (await call("jobs")).find(item => item.id === long.id && item.state === "running"));
    await assert.rejects(call("process-signal", { pid: job.pid, identity: "wrong-identity", signal: "KILL" }), /identity/);
    await call("job-stop", { id: long.id, signal: "TERM" });
    await until(async () => (await call("jobs")).find(item => item.id === long.id && item.state === "cancelled"));
    const processes = await call("processes");
    assert.ok(!processes.some(item => item.group === job.pid && !["Z", "X"].includes(item.state)));
  } finally {
    if (job) await call("job-stop", { id: job.id, signal: "KILL" }).catch(() => {});
  }
});

test("foreground terminals and detached jobs outlive the previous two-minute limit", { skip: !enabled || process.env.SOLARA_TEST_LONG !== "1", timeout: 170000 }, async t => {
  const state = await stateFixture(t);
  const terminals = new TerminalSessions();
  t.after(() => terminals.dispose());
  const session = await terminals.create({ clientKey: randomUUID(), distro, cwd: "/tmp" });
  let output = "";
  terminals.subscribe(session.id, 0, event => { if (event.type === "data") output += Buffer.from(event.data, "base64").toString(); });
  terminals.input(session.id, "unset HISTFILE; history -c\r");
  terminals.input(session.id, "sleep 125; printf '%s%s\\n' LONG_ TERMINAL_DONE\r");
  const job = await callLinuxRuntime(distro, "job-start", { ...state, cwd: "/tmp", command: "sleep 125; printf 'long-job-done\\n'" });
  try {
    await until(() => output.includes("LONG_TERMINAL_DONE"), 140000);
    const result = await until(async () => {
      const item = await callLinuxRuntime(distro, "job-log", { ...state, id: job.id });
      return item.job.state === "succeeded" ? item : null;
    });
    assert.ok(result.text.includes("long-job-done"));
    assert.equal(terminals.get(session.id).state, "running");
  } finally {
    await callLinuxRuntime(distro, "job-stop", { ...state, id: job.id, signal: "KILL" }).catch(() => {});
  }
});
