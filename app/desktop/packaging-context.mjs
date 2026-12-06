import { spawnSync } from "node:child_process";
import path from "node:path";

const inspectToken = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class SolaraPackagingContext { [DllImport("advapi32.dll", SetLastError=true)] public static extern bool GetTokenInformation(IntPtr token, int kind, out int value, int size, out int needed); }'
$value = 0; $needed = 0
if (-not [SolaraPackagingContext]::GetTokenInformation([Security.Principal.WindowsIdentity]::GetCurrent().Token, 29, [ref]$value, 4, [ref]$needed)) { throw 'Cannot inspect the packaging process token' }
Write-Output $value
`;

export function assertPackagingContext({ platform = process.platform, run = spawnSync } = {}) {
  if (platform !== "win32") return;
  const powershell = path.win32.join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
  const result = run(powershell, ["-NoProfile", "-NonInteractive", "-Command", inspectToken], { encoding: "utf8", windowsHide: true, timeout: 10000 });
  if (result.error || result.status !== 0 || !/^[01]$/.test(result.stdout?.trim() || "")) throw new Error("Could not verify the Windows packaging context. The existing release was not changed.");
  if (result.stdout.trim() === "1") throw new Error("Do not publish Windows desktop bundles from an AppContainer: runtime file access can fail. Build in a normal Windows user environment. The existing release was not changed.");
}
