import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { callLinuxHelper } from "./runtime.mjs";

test("a real private Linux keyring persists synthetic secrets across new D-Bus sessions without plaintext files", { skip: process.env.SOLARA_TEST_WSL !== "1", timeout: 45000 }, async () => {
  const source = String.raw`import hashlib,json,os,subprocess,tempfile
from pathlib import Path
scope={'__name__':'solara_keyring_probe'}
exec(compile(SOLARA_BOOTSTRAP['options']['source'],'solara-embedded','exec'),scope)
with tempfile.TemporaryDirectory(prefix='solara-keyring-qa-') as root:
    password='7'*64; secret='solara-synthetic-secret-never-a-real-account'
    def session():
        value=scope['Session']({'id':'vscode','profileHome':root,'keyringPassword':password})
        value.profile=Path(root)/'vscode';value.profile.mkdir(mode=0o700,exist_ok=True)
        environment={**value.env,'XDG_DATA_HOME':str(value.profile/'credential-data')}
        bus=subprocess.Popen(['dbus-daemon','--session','--nofork','--print-address=1'],stdout=subprocess.PIPE,stderr=value.log,env=environment,start_new_session=True)
        value.processes.append(bus);value.env['DBUS_SESSION_BUS_ADDRESS']=bus.stdout.readline().decode().strip()
        value.start_keyring()
        return value
    first=session()
    try:
        stored=subprocess.run(['secret-tool','store','--label=Solara synthetic QA','application','solara-qa'],input=secret.encode(),env=first.env,capture_output=True,timeout=8)
        if stored.returncode: raise ValueError('Synthetic secret could not be stored')
    finally:first.dispose()
    before={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in (Path(root)/'vscode/credential-data/keyrings').glob('*') if p.is_file()}
    second=session()
    try:
        result=subprocess.run(['secret-tool','lookup','application','solara-qa'],env=second.env,capture_output=True,timeout=8)
        restored=result.returncode==0 and result.stdout.decode().rstrip('\n')==secret
    finally:second.dispose()
    files=list((Path(root)/'vscode/credential-data/keyrings').glob('*'))
    encrypted=bool(files) and all(secret.encode() not in p.read_bytes() and password.encode() not in p.read_bytes() for p in files if p.is_file())
    private=all(p.stat().st_mode & 0o077==0 for p in files if p.is_file())
    print(json.dumps({'ok':True,'result':{'restored':restored,'encrypted':encrypted,'private':private,'files':len(before)}}))`;
  const result = await callLinuxHelper(process.env.SOLARA_TEST_DISTRO || "Ubuntu", "test", { source: readFileSync(new URL("./embedded_apps.py", import.meta.url), "utf8") }, source, { timeoutMs: 40000 });
  assert.equal(result.restored, true); assert.equal(result.encrypted, true); assert.equal(result.private, true); assert.ok(result.files > 0);
});
