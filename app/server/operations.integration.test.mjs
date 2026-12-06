import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { callLinuxHelper, callLinuxRuntime } from "./runtime.mjs";
import { callOperations } from "./operations.mjs";

const enabled = process.env.SOLARA_TEST_WSL === "1";
const distro = process.env.SOLARA_TEST_DISTRO || "Ubuntu";
const rootFixture = `import json,re,subprocess
from pathlib import Path
b=SOLARA_BOOTSTRAP
unit=b['options']['unit']
assert re.fullmatch(r'solara-operations-test-[a-f0-9]{32}\\.service',unit)
path=Path('/run/systemd/system')/unit
if b['action']=='setup':
    with path.open('x') as stream: stream.write('[Unit]\\nDescription=Solara isolated operation check\\n[Service]\\nType=simple\\nExecStart=/usr/bin/sleep 180\\n')
else:
    subprocess.run(['systemctl','stop',unit],capture_output=True,timeout=15)
    path.unlink(missing_ok=True)
subprocess.run(['systemctl','daemon-reload'],check=True,timeout=15)
print(json.dumps({'ok':True,'result':True}),flush=True)
`;

test("structured operations validate paths, commands, versions, services and project trust", { skip: !enabled, timeout: 45000 }, async () => {
  const result = await callLinuxHelper(distro, "test", { source: readFileSync(new URL("./linux_operations.py", import.meta.url), "utf8") }, readFileSync(new URL("./linux_operations_test.py", import.meta.url), "utf8"));
  assert.equal(result.passed, true, result.output);
  assert.ok(result.tests >= 11);
});

test("real service start/restart/stop and stale confirmation only touch an owned temporary unit", { skip: !enabled || process.env.SOLARA_TEST_SERVICES !== "1", timeout: 90000 }, async t => {
  const unit = `solara-operations-test-${randomUUID().replaceAll("-", "")}.service`;
  const fixture = action => callLinuxHelper(distro, action, { unit }, rootFixture, { linuxUser: "root" });
  await fixture("setup");
  t.after(() => fixture("cleanup"));
  let detail = await callOperations(distro, "service", { unit });
  const initial = detail.version;
  for (const action of ["start", "restart", "stop"]) {
    const result = await callOperations(distro, "service-action", { unit, action, version: detail.version, confirmed: true }, { linuxUser: "root", timeoutMs: 60000 });
    assert.equal(result.ok, true);
    detail = result.service;
    assert.equal(detail.active, action === "stop" ? "inactive" : "active");
    if (action === "start") await assert.rejects(callOperations(distro, "service-action", { unit, action: "restart", version: initial, confirmed: true }, { linuxUser: "root" }), /changed/);
  }
  await assert.rejects(callOperations(distro, "service-action", { unit: "dbus.service", action: "stop", confirmed: true }, { linuxUser: "root" }), /Core system services/);
});

test("real port records expose a user process that can be ended by its exact identity", { skip: !enabled, timeout: 45000 }, async t => {
  const source = "import socket,time; s=socket.socket(); s.bind(('127.0.0.1',0)); s.listen(); print('PORT:'+str(s.getsockname()[1]),flush=True); time.sleep(120)";
  const command = `python3 -u -c '${source.replaceAll("'", `'"'"'`)}'`;
  const stateDirectory = `/tmp/solara-operations-state-${randomUUID()}`;
  const job = await callLinuxRuntime(distro, "job-start", { command, cwd: "~", stateDirectory });
  t.after(async () => {
    await callLinuxRuntime(distro, "job-stop", { id: job.id, stateDirectory, signal: "KILL" }).catch(() => {});
    await callLinuxHelper(distro, "cleanup", { path: stateDirectory }, `import json,shutil\nfrom pathlib import Path\np=Path(SOLARA_BOOTSTRAP['options']['path'])\nassert p.parent==Path('/tmp') and p.name.startswith('solara-operations-state-')\nshutil.rmtree(p,ignore_errors=True)\nprint(json.dumps({'ok':True,'result':True}),flush=True)`);
  });
  let port;
  for (let attempt = 0; attempt < 40; attempt++) {
    const result = await callLinuxRuntime(distro, "job-log", { id: job.id, stateDirectory });
    port = Number(/PORT:(\d+)/.exec(result.text)?.[1]);
    if (port) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(port);
  const socket = (await callOperations(distro, "ports")).entries.find(item => item.port === port);
  assert.ok(socket?.pids.length);
  const process = (await callLinuxRuntime(distro, "processes")).find(item => socket.pids.includes(item.pid));
  assert.ok(process);
  await callLinuxRuntime(distro, "process-signal", { pid: process.pid, identity: process.identity, signal: "TERM" });
  for (let attempt = 0; attempt < 20; attempt++) {
    if (!(await callOperations(distro, "ports")).entries.some(item => item.port === port)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail("The selected test port did not close");
});
