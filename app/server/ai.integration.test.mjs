import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { AiManager } from "./ai.mjs";
import { callLinuxHelper } from "./runtime.mjs";

test("real WSL Codex initializes, isolates provider config and enforces the read-only sandbox without model calls", {
  skip: process.env.SOLARA_TEST_WSL !== "1" || process.env.SOLARA_TEST_CODEX !== "1", timeout: 120000
}, async t => {
  const stateDirectory = `/tmp/solara-codex-test-${randomUUID()}`, home = stateDirectory + "/home";
  const fixture = `import json,os,re,shutil,subprocess,tomllib
from pathlib import Path
b=SOLARA_BOOTSTRAP; o=b['options']; root=Path(o['root'])
assert root.parent==Path('/tmp') and re.fullmatch(r'solara-codex-test-[a-f0-9-]{36}',root.name)
if b['action']=='setup':
    (root/'home').mkdir(parents=True)
    (root/'home'/'outside').symlink_to('/etc',target_is_directory=True)
    result=True
elif b['action']=='inspect':
    text=(root/o['provider']/'config.toml').read_text()
    config=tomllib.loads(text)
    result={'provider':config.get('model_provider'),'endpoint':config.get('model_providers',{}).get('solara_api',{}).get('base_url'),'containsKey':'test-credential-not-real' in text,'mode':oct((root/o['provider']/'config.toml').stat().st_mode&0o777)}
elif b['action']=='sandbox':
    target=root/'home'/'forbidden.txt'
    code="from pathlib import Path\\ntry:\\n Path("+repr(str(target))+").write_text('test')\\nexcept OSError as error:\\n assert error.errno in (13,30)\\n print('READ_ONLY_ENFORCED')\\nelse:\\n raise SystemExit('WRITE_WAS_ALLOWED')"
    run=subprocess.run([o['binary'],'sandbox','--permission-profile',':read-only','-C',str(root/'home'),'--','python3','-c',code],capture_output=True,timeout=20,env={**os.environ,'CODEX_HOME':str(root/'account')})
    result={'code':run.returncode,'output':run.stdout.decode(),'created':target.exists()}
else:
    shutil.rmtree(root,ignore_errors=True); result=True
print(json.dumps({'ok':True,'result':result}),flush=True)
`;
  const run = (action, options = {}) => callLinuxHelper("Ubuntu", action, { root: stateDirectory, ...options }, fixture, { timeoutMs: 30000 });
  await run("setup");
  const manager = new AiManager({ root: fileURLToPath(new URL("../", import.meta.url)), stateDirectory, testHome: home });
  t.after(async () => { manager.dispose(); await new Promise(resolve => setTimeout(resolve, 1200)); await run("cleanup"); });
  const status = await manager.status("Ubuntu", "account");
  assert.equal(status.requiresLogin, true); assert.equal(status.account, null);
  const paths = await manager.pathsFor("Ubuntu"), source = readFileSync(new URL("./linux_codex.py", import.meta.url), "utf8");
  await assert.rejects(callLinuxHelper("Ubuntu", "workspace", { ...paths, path: home + "/outside" }, source), /Choose a project/);
  await assert.rejects(callLinuxHelper("Ubuntu", "workspace", { ...paths, path: "relative-project" }, source), /absolute Linux project/);
  let binary;
  for (const provider of ["openai", "deepseek"]) {
    const result = await callLinuxHelper("Ubuntu", "prepare", { ...paths, provider, apiKey: "test-credential-not-real", model: provider === "deepseek" ? "deepseek-flash" : "test-model" }, source);
    binary = result.binary;
    const configuration = await run("inspect", { provider });
    assert.equal(configuration.provider, "solara_api"); assert.equal(configuration.containsKey, false); assert.equal(configuration.mode, "0o600");
    assert.equal(configuration.endpoint, provider === "deepseek" ? "https://api.deepseek.com" : "https://api.openai.com/v1");
  }
  const sandbox = await run("sandbox", { binary });
  assert.equal(sandbox.code, 0); assert.match(sandbox.output, /READ_ONLY_ENFORCED/); assert.equal(sandbox.created, false);
});
