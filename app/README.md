# Solara Workspace

For the public project overview and current setup instructions, start with
[the repository README](../README.md). See also the [user guide](../docs/USER_GUIDE.md),
[development guide](../docs/DEVELOPMENT.md), and [security boundaries](../SECURITY.md).
This file is the detailed implementation reference.

An early WSL-first desktop shell combining:

- a real Linux PTY terminal with streaming output, keyboard input, Ctrl+C, and resize support
- an Operations Center with guided GUI workflows for ports, services, storage, and project scripts
- an embedded Codex assistant running in WSL, with account login or OpenAI/DeepSeek API credentials
- a localhost-only Windows-to-WSL bridge
- live Linux CPU, disk, network, kernel, and systemd status
- real Windows network, audio, battery, and power indicators
- a local wallpaper library with animated scenes, video upload, preview, fill/fit controls, and automatic theme colors
- a visual WSL file manager with icon/list views, history, breadcrumbs, search, favorites, and properties
- independent multi-window file browsing with per-window paths
- multi-selection, cross-window copy/cut/paste, drag/drop, new text files and folders, and safe keep-both naming
- a real Trash view with original names, restore, permanent deletion and confirmed emptying
- independent image/media/PDF preview windows and a UTF-8 code editor with syntax colors and conflict detection
- persistent Simplified Chinese/English interface preferences shared with native menus and dialogs
- WSLg default-app opening, original-file download, and Open in Terminal actions
- persistent terminal sessions that preserve working directories, exports, and activated environments
- detached background tasks with durable Linux logs and exit status
- an Activity Monitor for jobs, reconnectable terminal sessions, and current-user processes
- Docker/Podman status, confirmed start/stop/restart, and on-demand logs without an AI dependency
- systemd service state, logs, and confirmed start/stop/restart/startup controls
- an APT software center for discovery, installed packages, and updates
- simulated dependency plans before every install, remove, or upgrade action
- installed WSLg desktop launcher discovery plus CLI executable fallbacks
- apt package statistics, updates, and cleanup

## Run

### Desktop Application

Double-click `start-solara.cmd`, or open the packaged
`release/Solara-win32-x64/Solara.exe`. This launches a standalone Windows
application, not a browser tab or browser app-mode shortcut. The client uses
Electron to reuse the existing interface, and manages the real WSL bridge in a
bundled Node utility process. Packaged users do not need a separate Node install.
Keep the executable together with the rest of its release folder.

- Native Windows window controls, taskbar identity, dark window frame, F11
  fullscreen, a tray icon, and single-instance restore are supported.
- Dock clicks restore existing views without resetting file locations or operation
  tools. Multiple windows have a count and switcher; right-click or Arrow Up opens
  the window menu, and Shift-click creates another window. Minimizing preserves
  the maximized layout for restoration.
- Closing the window hides it to the tray and preserves terminals. Use the
  tray's Exit command or Ctrl+Q to fully quit, with a warning about unsaved edits
  and terminal sessions. Only an app-owned bridge is stopped; independent
  background jobs remain in WSL while WSL is running.
- The bridge binds only to loopback on port 4173. An existing compatible Solara
  bridge can be reused. An unrelated/old listener produces an error instead of
  being killed or displayed in the application.
- Renderer Node integration is disabled, context isolation and sandboxing are
  enabled, external navigation/popups/network requests are denied, and original
  file downloads use a native Save dialog. No arbitrary Electron API is exposed
  to the interface.
- Client settings, wallpaper library, window position, and bridge diagnostics
  live in `%APPDATA%/Solara Workspace`. This is separate from a browser profile:
  custom wallpapers previously uploaded in the browser need to be imported in
  the client again. Linux project files, installed apps, and Docker data do not
  move or get recreated.

Build or update the desktop application from source:

```powershell
npm.cmd ci
npm.cmd run setup:codex
npm.cmd run desktop:package
npm.cmd run desktop:shortcuts
```

Close the desktop application completely before repackaging. The package command
replaces only the generated `release/Solara-win32-x64` bundle, excluding source,
tests, work files, and node_modules from the packaged app. The shortcut command
adds Desktop and Start Menu entries and does not overwrite shortcuts pointing
to another application. This is an unsigned portable Windows build, not yet a
signed installer or automatic updater. `npm.cmd run desktop` is the source-mode
application launcher; `npm.cmd start` remains a bridge-only developer command.
In a headless build environment, after `npm.cmd run build`,
`node desktop/package.mjs --reuse-icon` reuses validated existing PNG/ICO assets
instead of starting Electron to rasterize them. Regenerate icons normally when
changing `public/solara-mark.svg`.
`SOLARA_ELECTRON_ZIP_DIR` can point to an existing official Electron ZIP directory
when the environment cannot write the default download cache.
Windows packaging must run in a normal Windows user environment, not an
AppContainer. The packager checks this before changing the release directory.
An AppContainer-generated bundle can inherit runtime-file access metadata that
causes an ICU access-denied crash before application code runs. Rebuild the
bundle in the normal user environment rather than weakening Windows protection
or Electron's renderer sandbox.

### Browser Development

```powershell
npm.cmd install
npm.cmd run api
npm.cmd run dev
```

Open `http://127.0.0.1:5173`.

The browser route is retained only as a development/testing option. The normal
`start-solara.cmd` entry no longer opens a browser.

### Interface Language

Open Settings > Language to choose Simplified Chinese or English. Changes apply
immediately to open windows, application labels, confirmations, dates, the tray,
and native application menus without reconnecting terminal or AI sessions.
The desktop persists the preference in its profile's `language.json`; the
development browser uses `solara.language.v1` in localStorage. A native save
failure is reported instead of silently pretending the preference was saved.

User/AI messages, drafts, code, filenames, paths, service/package names, proper
product names, and command/log output are not translated. Unrecognized backend
errors have a localized summary and an explicitly expandable original-output
area. Publisher descriptions are labelled as originals. Windows file-picker
controls follow the Windows display language; Solara does not change the OS or
Linux locale.

The API bridge binds only to `127.0.0.1`. The terminal uses xterm.js and a real
Linux pseudo-terminal, managed by a Python-standard-library helper over
`wsl.exe`. Python 3 must be available in the selected Linux distribution; no
Windows native PTY build toolchain is required. Each terminal keeps its own
interactive login shell instead of spawning a new shell for every command.
AI plans and advanced maintenance commands pass through the visible review
drawer, then approved commands enter the live terminal. Operations Center and
container controls use confirmation dialogs and fixed-argument APIs,
independently of AI.

## Operations Center

Open the book icon labelled `操作中心` in the Dock or Applications menu. The
Terminal's `常用操作` tab and `操作搜索` composer open the same tools. Search
matches known operations; an unknown request never executes a fallback command.
Real Linux commands remain available in the unchanged Shell mode.

- Ports: search listening TCP/UDP ports and inspect their owning programs.
  End requires confirmation and the current user's exact process identity;
  system or unidentifiable owners remain view-only.
- Services: browse both loaded and installed systemd services, read the latest
  100 journal lines, and confirm start, stop, restart, enable, or disable.
  Core, masked, and uninstantiated template units are read-only. Startup
  toggles appear only for units supporting enabled/disabled state. Mutations
  reject stale service state and serialize changes to the same unit.
- Storage: choose a folder graphically and inspect size-ranked files/folders,
  drill down, or open Files. Scans remain inside the user's Linux home, do not
  follow symlinks or cross filesystems, and never delete data. Partial results
  and timeouts are reported rather than treated as complete scans.
- Projects: choose a home-directory project or use Files > folder context menu
  > `运行项目`. Run a declared package.json script or a top-level Python file
  after trusting the project, then view logs, stop the task, or open Activity
  Monitor. Existing `.venv` Python is preferred. Linux runtimes are checked;
  Windows npm/pnpm discovered through WSL interop is not accepted as Linux
  Node.js. Missing dependencies are not installed automatically. This first
  version does not add arbitrary Python arguments or invent project commands.

These are goal-oriented forms backed by typed, allowlisted APIs, not an AI
planner or a shell command builder. The actual commands are available in
collapsible advanced details. System service mutations use WSL root internally
after explicit confirmation; the localhost bridge must never be exposed to a
network. Project scripts still execute trusted project code as the Linux user.
Destructive storage cleanup remains an advanced, reviewed action, not a
one-click automatic disk cleaner.

## Terminals And Tasks

- Type directly in Terminal for interactive programs, arrow keys, history,
  password prompts, Python REPLs, and full-screen terminal applications. The
  command composer is optional. It will not inject a shell command into a
  detected foreground program; interact with the terminal or interrupt it first.
  Failed command submissions retain the command for correction and retry.
- Closing a terminal window detaches the view, not the shell. Reopen it from
  Activity Monitor > Sessions. Browser refresh restores terminal windows and
  reconnects their original sessions. Use End session to stop a shell explicitly.
- Terminal sessions last while the local bridge runs. Restarting the bridge,
  shutting down WSL, or rebooting Windows ends those sessions. Independent
  background tasks have a separate lifecycle and are not ended by closing views.
- Use the command composer's play button, or Activity Monitor > New task, for
  long scripts and development servers. Tasks use a separate login shell in the
  selected directory: include `source /path/to/venv/bin/activate && ...` in the
  task command when an activated environment is needed. Do not add `&` yourself.
- Background tasks survive browser and bridge restarts while WSL remains
  running. They do not survive WSL shutdown or Windows reboot and are not
  automatically restarted. Stale running records are shown as interrupted.
- Logs and task metadata stay in the Linux user's `~/.local/state/solara/jobs`,
  with private directory/file modes. Each log retains up to approximately 8 MiB;
  the UI reads its latest 128 KiB. There is no two-minute task/PTY timeout and
  large output does not terminate a process. Terminal replay is bounded to
  1 MiB per session and frontend scrollback to 5,000 lines to limit memory use.
- Activity Monitor lists only the current Linux user's processes, with CPU,
  memory, PID, and command information. Confirmed End sends SIGTERM; Kill sends
  SIGKILL. PID identity includes Linux boot id and process start time to reject
  stale/reused PIDs. Job stop targets that job's process group, not unrelated
  processes. System/bridge ancestors are protected from direct process actions.

Runtime controls reject foreign browser origins and require JSON POST bodies.
The service is for this user's local machine, not a remotely exposed web shell.

Read-only structured endpoints:

- `GET /api/status`
- `GET /api/projects`
- `GET /api/files`
- `GET /api/files/info`
- `GET /api/files/content` (also HEAD; byte ranges and ETags)
- `GET /api/containers`
- `GET /api/system`
- `GET /api/maintenance`
- `GET /api/packages`
- `GET /api/packages/details`
- `GET /api/activity`
- `GET /api/terminals`
- `GET /api/terminals/:id/events` (SSE replay and live output)
- `GET /api/jobs/:id/log`
- `GET /api/operations/ports`, `/services`, `/service`
- `GET /api/operations/storage`, `/projects`, `/project`

Local user-triggered controls:

- `POST /api/host/open-settings`
- `POST /api/wsl/action`
- `POST /api/packages/preview`
- `POST /api/packages/action`
- `POST /api/apps/launch`
- `POST /api/files/action`
- `POST /api/files/open`
- `POST /api/files/trash`
- `POST /api/files/write`
- `POST /api/containers/action`
- `POST /api/terminals`
- `POST /api/terminals/:id/input`, `/resize`, `/end`
- `POST /api/jobs`
- `POST /api/jobs/:id/signal`
- `POST /api/processes/selected/signal`
- `POST /api/operations/service-action`
- `POST /api/operations/project-start`

Package actions do not accept arbitrary shell commands. They use validated APT
package names, a fixed install/remove/upgrade allowlist, and a visible
`apt-get -s` simulation before the user can confirm a real change. Desktop app
launching is similarly restricted to installed `.desktop` files returned by
the selected WSL distribution.

Files can browse the whole selected Linux filesystem. Mutating file operations
are deliberately limited to the current Linux user's home directory and use a
fixed action allowlist. Readable files outside home can be copied into home;
cut, rename, create, Trash, and editor writes remain home-bound. Copy keeps
symlinks as symlinks rather than following them. Transfers stage their output
before publication and use Linux no-overwrite renames. Unsupported filesystems
return an error rather than falling back to an unsafe overwrite. Existing names
are kept with `(copy)` suffixes, and partial batch results are reported.

The file clipboard is shared across Solara windows in the current browser tab,
not the operating system clipboard. Ctrl/Cmd+C, X, V and A, Shift/Ctrl selection,
F2, Delete, and Ctrl+Shift+N are supported. Dragging moves by default; holding
Ctrl copies. External desktop-file upload is not implied by internal drag/drop.
The path button or Ctrl+L opens an editable Linux folder address. Alt+Left/Right
navigates history, Alt+Up opens the parent, Ctrl+H toggles hidden files, and F5
refreshes the current folder. File and directory-picker dialogs support Escape,
contained Tab navigation, and restoring keyboard focus to their opening control.

Trash uses the home `$XDG_DATA_HOME/Trash` location and the
[freedesktop Trash format](https://specifications.freedesktop.org/trash/1.0/).
External-volume Trash directories are not aggregated. Restore never overwrites
an existing file. Emptying checks the confirmed listing revision so new unseen
items are not silently deleted. File changes notify other open Solara file
windows; changes from other applications appear on Refresh.

Built-in editing accepts regular UTF-8 files up to 1 MiB; saving checks the
version on disk before replacing the file, and unsaved windows ask before
closing/reloading. The [CodeMirror](https://codemirror.net/) editor loads on
demand, with filename-based language detection and a muted Vim-inspired Solara
palette for keywords, strings, comments, numbers, functions, and types. JavaScript,
TypeScript, Python, JSON, shell scripts, and other supported grammars load lazily.
Unrecognized files remain plain text, and a syntax-loader failure does not disable
editing. If the editor component itself fails to load, a plain textarea remains
available. Editing is Vim-first: i/Esc switch insert/normal mode, / finds text,
n/N navigate matches, :number jumps to a line, :w saves, and :wq saves then closes.
Ctrl+S remains available without overriding Vim's Ctrl+F paging or Ctrl+V block
selection. Graphical find/replace, line navigation and persisted font size are
also available. Native menu accelerators defer to the focused Vim editor.
Language changes preserve the document, selection, undo history and unsaved changes.
Recovery drafts stay in local native storage (IndexedDB in browser development),
with explicit recovery, quota/error reporting and disk-conflict review before saving.
Recent files reflect actual successful opens. File windows, paths and geometry
are restored automatically; named workspace layouts merge with current windows
without replaying shell commands, project scripts or AI requests. These snapshots
do not preserve ended terminal processes or unsent AI/composer text. Production dependency
licenses are bundled in `desktop/assets/THIRD-PARTY-NOTICES.txt`.

Media content streams with backpressure and byte ranges.
Unknown/binary files download as attachments; preview responses use nosniff and
a sandbox CSP rather than executing supplied HTML/scripts on the app origin.
Native opening uses the distribution's configured `xdg-open`/GIO handler and
reports missing handlers. WSLg applications open as their own Windows-managed
windows, not embedded web windows.

Container availability requires a responding engine, not just an installed CLI.
When the WSL engine is unavailable and Docker Desktop is installed, the bridge
can manage its existing `desktop-linux` context directly. That view is labelled
Docker Desktop and is shared across Windows/WSL, not distribution-isolated.
This does not enable Ubuntu's native `/var/run/docker.sock`; enable Docker
Desktop WSL integration separately for native `docker` commands and Linux-path
bind mounts. No second engine is installed and running user containers are not
restarted to change integration settings. The panel can start existing Docker
Desktop, list workloads, confirm start/stop/restart of one full container ID,
and read its last 200 log lines. Create/Compose remains available through CLI.

Custom wallpapers are resized and encoded in the browser, then stored in
IndexedDB for the current browser profile. The selected wallpaper and fit mode
are restored from local storage. Palette extraction is also local: no wallpaper
image is sent to the WSL bridge or an external service.

The built-in coast wallpaper is a real MP4 animation generated from the original
coastal illustration, with moving clouds, waves, foam, and reflections. It retains
the original artwork's style and composition. The default H.264 derivative is
an enhanced 1920x1080 version at a constant 30 FPS, with no audio. The generated
master itself is 1344x768: this is an offline Real-ESRGAN enhancement, not a native
1080p recording. A separate 1280x720 Smooth version remains in the wallpaper
library for lower playback load. Both versions blend the loop boundary offline.
The default gentle version runs at half the original motion speed, with optical
flow interpolation performed offline: each loop is 18.4 seconds, and the browser
still plays a normal 30 FPS video at its default playback rate.
No canvas effects or moving still-image layers run on the desktop. The unmodified
original illustration is also available as a static built-in wallpaper.
Custom MP4 and WebM files can be used as muted looping wallpapers. Motion can be
paused globally. Animation and video playback also pause while the page is
hidden, during window dragging/resizing, or behind a maximized window. Settings
and library thumbnails stay static, so only the desktop decodes a video.
Video wallpapers use native muted looping playback, preload the local clip, and
keep the last decoded frame visible while paused. Local MP4 and WebM files support
HTTP byte ranges, HEAD requests, correct media types, and ETag validation so
seeking and returning to the loop start do not require downloading the whole file.

Window dragging updates one compositor transform per animation frame and
commits its position when released; resizing also commits state only on release.
Panels retain their dark translucent backgrounds without continuously blurring
the moving wallpaper. Status queries share in-flight work and short-lived caches
to avoid spawning duplicate WSL and PowerShell processes across browser tabs.

The source animation was generated with the user's approval in Canva on
2026-12-03, using `public/solara-wallpaper.png` as its sole scene reference.
Media provenance and licensing limits are documented in [ASSETS.md](../docs/ASSETS.md).
The enhancement model and portable build tool come from
[Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) and run locally;
neither super-resolution nor optical-flow interpolation runs during playback.

The legacy local-only `POST /api/command` batch endpoint remains for compatibility.
It still has bounded output and a two-minute timeout. The desktop's interactive
terminal and background tasks no longer use that endpoint.

## Codex Assistant

The Dock's `Codex 助手`, Terminal's Ask AI composer, and a folder's
`用 Codex 协助此项目` action open the same assistant. The old fixed local AI
planner has been removed: responses and tool actions use the official Codex
app-server JSONL protocol. Commands run inside the selected WSL distribution,
not in Windows PowerShell. The bundled Linux x64 runtime is Codex 0.174.0, from
the official `@openai/codex` npm distribution; provenance and checksums are in
`server/bin/codex-manifest.json`, with its Apache license alongside it.
To prepare those generated files after cloning, run `npm.cmd run setup:codex`
before packaging. It downloads the pinned official package only when needed,
verifies the archive SHA-512 and runtime SHA-256 checksums, and reuses verified
files offline. This does not need a key or make a model request. The runtime is
not tracked in Git and is not downloaded again on every app launch.

Three login modes are available:

- Codex/ChatGPT account: authorize through the official browser or device-code
  flow. This client's WSL profile is separate from Windows Codex. Existing
  Windows tokens are not extracted or copied. Having a ChatGPT account does
  not mean this separate Linux profile is already signed in.
- OpenAI API: enter a key in the desktop login panel. The provider endpoint is
  fixed to `https://api.openai.com/v1` and uses the Responses protocol.
- DeepSeek API: enter a DeepSeek key in the same panel. The endpoint is fixed
  to `https://api.deepseek.com`, using DeepSeek's documented Codex/Responses
  integration. `deepseek-flash` is the default model and the model can be edited.

API keys travel through restricted desktop IPC, never through the public HTTP
configuration API. They are session-only by default. Remembering a key is an
explicit option and uses Electron safeStorage/Windows encryption in
`%APPDATA%/Solara Workspace/ai-credentials.bin`; plaintext fallback is refused.
Keys are not stored in localStorage, project files, chat metadata, or Linux
provider config. They are supplied to the Codex process through its environment
over the private WSL stdin bootstrap and excluded from tool-shell environments.
Account credentials are stored by Codex itself in its private WSL profile.

The dedicated WSL state root is `~/.local/state/solara/codex`, containing the
verified runtime and separate account/OpenAI/DeepSeek profiles. No global WSL
Codex install or user `~/.codex` configuration is replaced. A private loopback
CONNECT relay lets the model process use the existing Windows proxy when needed;
it is restricted to official OpenAI, ChatGPT, and DeepSeek hostnames, does not
change system proxy settings, and does not choose a different geographic exit.

Choose a project under the Linux home directory, or use the Solara source
shortcut. Before creating a conversation, the user must consent to sending chat
and assistant-read project content to the selected provider. The embedded
developer context describes Solara's actual modules and graphical workflows;
Codex can then inspect README/AGENTS/manifests and relevant project files.
Read-only mode rejects elevated command and file-change approvals. Project-write
mode allows ordinary project edits in the Codex workspace sandbox; extra command
or file permissions require a visible one-time approval. No approval rules are
silently persisted and unsupported permission requests fail closed. Tool output,
diffs, stop controls, and per-provider persisted conversation history are exposed
in the interface. Reasoning internals are not displayed as chat content.

Folder and Terminal assistant handoffs open independent windows, keeping the
existing conversation and any unsent draft intact. New conversation returns to
project permission setup rather than immediately creating an empty server thread.
Selecting history first shows its original project and consent controls; restore
only starts after consent. A running task permits drafting the next message but
never automatically sends it. Chinese IME confirmation does not submit messages
or commands in the assistant or Terminal composer.

This does not override provider access policies. An
`unsupported_country_region_territory` response is a provider region restriction,
not a missing-key error; creating a key does not resolve it. Follow the official
supported-region guidance or contact provider support. No region-switching or
credential-copy workaround is implemented. Without a valid account authorization
or API key, real model responses cannot be verified or used.

## Verification

`npm.cmd test` runs the unit/HTTP tests; real-WSL integration tests are opt-in:

```powershell
$env:SOLARA_TEST_WSL = '1'
$env:SOLARA_TEST_SERVICES = '1'
$env:SOLARA_TEST_CODEX = '1'
$env:SOLARA_TEST_LONG = '1'
npm.cmd test
```

The long test runs both a foreground PTY command and a detached task for 125
seconds to cover the old timeout boundary. Tests use independent task storage
in isolated directories and only terminate processes they created.
`SOLARA_RUNTIME_STATE_DIR` can override the Linux job-state path for isolated
browser QA; it is not a client-supplied API option.
`SOLARA_FILES_TEST_HOME` similarly overrides file write/Trash boundaries for
isolated QA and is never accepted in an HTTP body. File tests use private
temporary homes and do not inspect or empty the user's actual Trash.
Operations tests also cover structured parsing, path boundaries, project trust,
runtime detection, service protections, and stale confirmations. The optional
service integration test requires WSL root and creates only its own uniquely
named temporary unit under `/run/systemd/system`, then stops and removes it.
No existing service or container is restarted by the test suite.
Desktop policy tests cover loopback port validation, foreign listener rejection,
navigation restrictions, original-file download filtering, and monitor-safe
window bounds. `SOLARA_DESKTOP_PORT` and `SOLARA_DESKTOP_USER_DATA` allow isolated
desktop QA; neither is supplied through the frontend or an HTTP request.
AI tests cover stream correlation, single-use approvals, stopping, secret
redaction, encrypted-vault behavior, and region errors. The opt-in Codex test
initializes the real Linux runtime in an isolated state root and proves its
read-only sandbox denies a write; it does not log in or make model requests.
`SOLARA_AI_STATE_DIR` allows an isolated Codex state root for desktop QA.
Rendered conversation tests use a clearly simulated Codex transport. Live
account and API-provider generation must be reported separately from those tests.
