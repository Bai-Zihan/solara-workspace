@echo off
setlocal
cd /d "%~dp0"

if exist "release\Solara-win32-x64\Solara.exe" (
  start "" "release\Solara-win32-x64\Solara.exe"
  exit /b 0
)

if not exist node_modules (
  echo Installing Solara dependencies...
  call npm.cmd install
  if errorlevel 1 exit /b 1
)

echo Building Solara Workspace...
call npm.cmd run build
if errorlevel 1 exit /b 1

echo Starting Solara desktop application...
set ELECTRON_RUN_AS_NODE=
call node_modules\.bin\electron.cmd desktop\main.mjs
