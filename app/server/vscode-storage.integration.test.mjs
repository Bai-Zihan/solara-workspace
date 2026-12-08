import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import test from "node:test";
import { EmbeddedSession } from "./embedded-apps.mjs";
import { callLinuxHelper, spawnLinuxHelper } from "./runtime.mjs";

test("real Linux VS Code SecretStorage survives a complete private display and keyring restart", { skip: process.env.SOLARA_TEST_NATIVE_APPS !== "1", timeout: 100000 }, async t => {
  const distro = process.env.SOLARA_TEST_DISTRO || "Ubuntu";
  const extension = `const fs=require('node:fs'),vscode=require('vscode');
exports.activate=async context=>{try{const before=await context.secrets.get('solara-probe');if(process.env.SOLARA_PROBE_PHASE==='first')await context.secrets.store('solara-probe','synthetic-solara-probe-not-an-account');const after=await context.secrets.get('solara-probe');fs.writeFileSync(process.env.SOLARA_PROBE_RESULT,JSON.stringify({foundBefore:before==='synthetic-solara-probe-not-an-account',foundAfter:after==='synthetic-solara-probe-not-an-account'}));}catch{fs.writeFileSync(process.env.SOLARA_PROBE_RESULT,JSON.stringify({error:true}));}};`;
  const fixture = await callLinuxHelper(distro, "test", { extension }, String.raw`import json,tempfile
from pathlib import Path
root=Path(tempfile.mkdtemp(prefix='solara-code-storage-qa-'))
probe=root/'probe';probe.mkdir()
(probe/'package.json').write_text(json.dumps({'name':'storage-probe','publisher':'solara-test','version':'1.0.0','engines':{'vscode':'^1.80.0'},'activationEvents':['*'],'main':'./extension.cjs','capabilities':{'untrustedWorkspaces':{'supported':True}}}))
(probe/'extension.cjs').write_text(SOLARA_BOOTSTRAP['options']['extension'])
(root/'probe.txt').write_text('Synthetic storage test. No real credentials.\n')
print(json.dumps({'ok':True,'result':{'root':str(root)}}))`);
  const sessions = [];
  async function close(session) {
    session.dispose();
    if (session.child.exitCode === null) await once(session.child, "exit");
  }
  t.after(async () => {
    for (const session of sessions) await close(session);
    await callLinuxHelper(distro, "test", fixture, String.raw`import json,shutil
from pathlib import Path
root=Path(SOLARA_BOOTSTRAP['options']['root']).resolve(strict=True)
if root.parent!=Path('/tmp') or not root.name.startswith('solara-code-storage-qa-'):raise ValueError('Wrong isolated fixture')
shutil.rmtree(root)
print(json.dumps({'ok':True,'result':True}))`);
  });
  const wrapper = String.raw`scope={'__name__':'solara_storage_qa'}
exec(compile(SOLARA_BOOTSTRAP['options']['qaSource'],'solara-embedded','exec'),scope)
Original=scope['Session']
class ProbeSession(Original):
    def app_args(self,target,reuse=False):
        return super().app_args(target,reuse)+['--verbose','--vmodule=*/components/os_crypt/*=1','--extensionDevelopmentPath='+SOLARA_BOOTSTRAP['options']['qaRoot']+'/probe']
    def start(self):
        self.env['SOLARA_PROBE_PHASE']=SOLARA_BOOTSTRAP['options']['qaPhase']
        self.env['SOLARA_PROBE_RESULT']=SOLARA_BOOTSTRAP['options']['qaRoot']+'/'+SOLARA_BOOTSTRAP['options']['qaPhase']+'.json'
        return super().start()
scope['Session']=ProbeSession
try:scope['main'](SOLARA_BOOTSTRAP['options'])
except Exception:scope['emit']({'event':'error'})`;
  const source = readFileSync(new URL("./embedded_apps.py", import.meta.url), "utf8");
  for (const phase of ["first", "second"]) {
    const session = new EmbeddedSession(distro, "vscode", fixture.root + "/probe.txt", { profileHome: fixture.root, keyringPassword: "8".repeat(64),
      spawn: (distribution, action, options) => spawnLinuxHelper(distribution, action, { ...options, qaRoot: fixture.root, qaPhase: phase, qaSource: source }, wrapper) });
    sessions.push(session); await session.ready; assert.equal(session.publicView().credentialStore, "encrypted");
    const result = await callLinuxHelper(distro, "test", { path: fixture.root + "/" + phase + ".json" }, String.raw`import json,time
from pathlib import Path
file=Path(SOLARA_BOOTSTRAP['options']['path']);end=time.monotonic()+30
while not file.exists() and time.monotonic()<end:time.sleep(0.2)
result=json.loads(file.read_text()) if file.exists() else {'error':True}
if not result.get('foundAfter') or file.stem=='second' and not result.get('foundBefore'):
    logs=[]
    for log in (file.parent/'vscode/logs').rglob('*.log'):
        text=log.read_text(errors='replace')[-65536:]
        logs.extend(line[:400] for line in text.splitlines() if 'storage-probe' in line or '[error]' in line.lower() or 'encryption' in line.lower() or 'secretstorage' in line.lower())
    result['diagnostics']=logs[:30]
print(json.dumps({'ok':True,'result':result}))`, { timeoutMs: 35000 });
    assert.equal(result.error, undefined, JSON.stringify({phase,...result})); assert.equal(result.foundAfter, true, JSON.stringify({phase,...result})); assert.equal(result.foundBefore, phase === "second", JSON.stringify({phase,...result}));
    await close(session);
  }
});
