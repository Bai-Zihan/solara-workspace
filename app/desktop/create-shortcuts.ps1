$ErrorActionPreference = 'Stop'
$appRoot = Split-Path -Parent $PSScriptRoot
$executable = Join-Path $appRoot 'release\Solara-win32-x64\Solara.exe'
if (-not (Test-Path -LiteralPath $executable -PathType Leaf)) { throw 'Build the desktop application before creating shortcuts.' }
$shell = New-Object -ComObject WScript.Shell
$locations = @([Environment]::GetFolderPath('DesktopDirectory'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'Solara Workspace'))
foreach ($location in $locations) {
    if (-not (Test-Path -LiteralPath $location)) { New-Item -ItemType Directory -Path $location | Out-Null }
    $shortcutPath = Join-Path $location 'Solara Workspace.lnk'
    $shortcut = $shell.CreateShortcut($shortcutPath)
    if ((Test-Path -LiteralPath $shortcutPath) -and $shortcut.TargetPath -ne $executable) { throw "Existing shortcut has another target: $shortcutPath" }
    $shortcut.TargetPath = $executable
    $shortcut.WorkingDirectory = Split-Path -Parent $executable
    $shortcut.IconLocation = "$executable,0"
    $shortcut.Description = 'Solara Workspace - WSL desktop application'
    $shortcut.Save()
    Write-Output $shortcutPath
}
