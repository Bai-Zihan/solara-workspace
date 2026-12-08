import test from "node:test";
import assert from "node:assert/strict";
import { DesktopApps, findWindowsCode, createDesktopAppsRouter } from "./desktop-apps.mjs";

function fixture({ windows = true, extension = true, firefox = false, linuxCode = false, wslg = true, canInstall = true } = {}) {
  const calls = [], state = { windows, extension, firefox, linuxCode, wslg, canInstall };
  const manager = new DesktopApps({
    detectCode: () => state.windows ? { executable: "Code.exe", cli: "cli.js" } : null,
    cli: async (_, args) => { calls.push({ type: "windows", args }); if (args[0] === "--list-extensions") return state.extension ? "ms-vscode-remote.remote-wsl\n" : ""; if (args[0] === "--install-extension") state.extension = true; return ""; },
    linux: async (distro, action, options, settings) => {
      calls.push({ type: "linux", distro, action, options, settings });
      if (action === "status") return { wslg: state.wslg, canInstall: state.canInstall, firefox: state.firefox ? "/usr/bin/firefox" : null, vscode: state.linuxCode ? "/usr/share/code/code" : null };
      if (action === "path") return { path: options.path === "~" ? "/home/demo" : options.path, directory: true };
      if (action === "install") { if (options.id === "firefox") state.firefox = true; else state.linuxCode = true; return { installed: true }; }
      if (action === "launch") return { launched: true };
    }
  });
  return { manager, calls, state };
}

test("Windows VS Code takes priority over Linux and opens the exact WSL path as an argument", async () => {
  const f = fixture({ linuxCode: true });
  const target = "/home/demo/project with spaces/中文;$(not-a-command)";
  assert.deepEqual(await f.manager.launch("Ubuntu", { id: "vscode", path: target }), { launched: true, provider: "windows-wsl" });
  assert.deepEqual(f.calls.find(call => call.args?.[0] === "--new-window").args, ["--new-window", "--remote", "wsl+Ubuntu", target]);
  assert.equal(f.calls.some(call => call.action === "install" || call.action === "launch"), false);
});

test("existing Linux VS Code is reused only when Windows VS Code is absent", async () => {
  const f = fixture({ windows: false, linuxCode: true });
  assert.equal((await f.manager.launch("Ubuntu", { id: "vscode" })).provider, "linux");
  assert.deepEqual(f.calls.find(call => call.action === "launch").options, { id: "vscode", path: "/home/demo" });
  assert.equal(f.calls.some(call => call.action === "install"), false);
});

test("missing VS Code produces a Linux installation offer but never silently installs", async () => {
  const f = fixture({ windows: false });
  const result = await f.manager.launch("Ubuntu", { id: "vscode" });
  assert.equal(result.launched, false); assert.equal(result.plan.provider, "linux");
  assert.equal(f.calls.some(call => call.action === "install"), false);
  await assert.rejects(f.manager.install("Ubuntu", { id: "vscode", token: result.plan.token, confirmed: false }), /fresh confirmation/);
  await f.manager.install("Ubuntu", { id: "vscode", token: result.plan.token, confirmed: true });
  const installed = f.calls.find(call => call.action === "install");
  assert.equal(installed.options.id, "vscode"); assert.equal(installed.settings.linuxUser, "root");
  assert.equal((await f.manager.launch("Ubuntu", { id: "vscode" })).launched, true);
});

test("Firefox offers a confirmed Linux install and then launches as the regular user", async () => {
  const f = fixture(); const offered = await f.manager.launch("Ubuntu", { id: "firefox" });
  await f.manager.install("Ubuntu", { id: "firefox", token: offered.plan.token, confirmed: true });
  await f.manager.launch("Ubuntu", { id: "firefox" });
  assert.equal(f.calls.find(call => call.action === "launch").settings, undefined);
  assert.equal(f.calls.some(call => call.args?.includes("--install-extension")), false);
});

test("Windows Code without the WSL extension asks only to add WSL support, not Linux Code", async () => {
  const f = fixture({ extension: false }); const offer = await f.manager.launch("Ubuntu", { id: "vscode" });
  assert.equal(offer.plan.provider, "windows-wsl");
  await f.manager.install("Ubuntu", { id: "vscode", token: offer.plan.token, confirmed: true });
  assert.deepEqual(f.calls.find(call => call.args?.[0] === "--install-extension").args, ["--install-extension", "ms-vscode-remote.remote-wsl"]);
  assert.equal(f.calls.some(call => call.action === "install"), false);
});

test("installation confirmations are single-use and bound to the app, distribution, and provider", async () => {
  const f = fixture({ windows: false }); const { plan } = await f.manager.launch("Ubuntu", { id: "vscode" });
  await assert.rejects(f.manager.install("Debian", { id: "vscode", token: plan.token, confirmed: true }), /fresh confirmation/);
  await assert.rejects(f.manager.install("Ubuntu", { id: "firefox", token: plan.token, confirmed: true }), /fresh confirmation/);
  f.state.windows = true;
  await assert.rejects(f.manager.install("Ubuntu", { id: "vscode", token: plan.token, confirmed: true }), /availability changed/);
  await assert.rejects(f.manager.install("Ubuntu", { id: "vscode", token: plan.token, confirmed: true }), /fresh confirmation/);
  assert.equal(f.calls.some(call => call.action === "install"), false);
});

test("arbitrary programs, arguments, control characters and unsupported Linux GUI environments are rejected", async () => {
  const f = fixture();
  for (const input of [null, {}, { id: "cmd.exe" }, { id: "vscode", args: ["--disable-workspace-trust"] }, { id: "vscode", path: "x\0y" }]) await assert.rejects(f.manager.launch("Ubuntu", input));
  const noGui = fixture({ windows: false, wslg: false });
  await assert.rejects(noGui.manager.launch("Ubuntu", { id: "firefox" }), /WSLg/);
  const noApt = fixture({ windows: false, canInstall: false });
  await assert.rejects(noApt.manager.launch("Ubuntu", { id: "vscode" }), /APT/);
});

test("Windows detection uses environment-derived locations and skips relative PATH entries and unrelated products", () => {
  const seen = [];
  const env = { LOCALAPPDATA: "C:\\Users\\YOUR_USER\\AppData\\Local", PATH: ".;relative;C:\\Portable\\Code\\bin" };
  assert.equal(findWindowsCode({ platform: "linux", env }), null);
  const found = findWindowsCode({ platform: "win32", env, exists: file => { seen.push(file); return ["C:\\Portable\\Code\\Code.exe", "C:\\Portable\\Code\\resources\\app\\out\\cli.js"].includes(file); }, read: () => JSON.stringify({ applicationName: "code" }) });
  assert.equal(found.executable, "C:\\Portable\\Code\\Code.exe");
  assert.ok(seen.every(file => /^[A-Z]:\\/.test(file)));
  assert.equal(findWindowsCode({ platform: "win32", env, exists: () => true, read: () => JSON.stringify({ applicationName: "unrelated" }) }), null);
});

test("HTTP application routing preserves method and request boundaries", async () => {
  const responses = [], f = fixture();
  const router = createDesktopAppsRouter({ manager: f.manager, getDistro: async value => { if (value !== "Ubuntu") throw new Error("Unknown distribution"); return value; }, readBody: async req => req.body, json: (_, status, value) => responses.push({ status, value }) });
  assert.equal(await router({ method: "GET" }, {}, new URL("http://localhost/api/else")), false);
  await router({ method: "POST", body: JSON.stringify({ distro: "Ubuntu", id: "vscode", command: "exec" }) }, {}, new URL("http://localhost/api/desktop-apps/launch"));
  assert.equal(responses.at(-1).status, 400);
  await router({ method: "DELETE" }, {}, new URL("http://localhost/api/desktop-apps"));
  assert.equal(responses.at(-1).status, 400);
  await router({ method: "GET" }, {}, new URL("http://localhost/api/desktop-apps?distro=Ubuntu"));
  assert.equal(responses.at(-1).value.apps[1].provider, "windows-wsl");
  assert.equal(JSON.stringify(responses.at(-1).value).includes("Code.exe"), false);
});

test("versioned Windows Code resources use only the active hexadecimal version from its launcher", () => {
  const root = "C:\\Programs\\Microsoft VS Code", version = "0123456789";
  const found = findWindowsCode({ platform: "win32", env: { ProgramFiles: "C:\\Programs" },
    exists: file => [root + "\\Code.exe", root + "\\" + version + "\\resources\\app\\out\\cli.js"].includes(file),
    read: file => file.endsWith("\\bin\\code") ? 'VERSIONFOLDER="' + version + '"\n' : JSON.stringify({ applicationName: "code" }) });
  assert.equal(found.cli, root + "\\" + version + "\\resources\\app\\out\\cli.js");
});
