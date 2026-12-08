# Solara Workspace

[简体中文](../README.md) · [Installation](INSTALLATION.md) · [User Guide](USER_GUIDE.md) · [Development](DEVELOPMENT.md) · [Security](../SECURITY.md)

Solara is a Windows desktop client for real WSL workflows. It combines familiar graphical operations, an interactive Linux terminal, and an optional embedded Codex assistant. Routine tasks do not require remembering shell commands, but a real shell remains available.

This is a standalone Electron application, not a browser shortcut. Files, shells, packages and projects live in your selected WSL distribution. It is not a Linux distribution, GNOME/KDE replacement, compositor, or replacement for WSLg.

## Features

- A dark, translucent multi-window desktop with a Dock, tray, resizing, fullscreen, movable desktop shortcuts and Chinese/English UI.
- A real XDG/`~/Desktop` folder with files, folder creation, typed file creation, shared clipboard actions, default openers and per-distribution icon positions.
- Windows audio, supported hardware brightness, Wi-Fi and Bluetooth controls; some actions open fixed Windows settings pages.
- A visual Linux file manager, right-click typed file creation, default openers, actual recent-open history, Trash, cross-window file operations and media previews.
- A Vim-first CodeMirror editor with syntax colors, graphical find/replace, line navigation, font size and local recovery drafts.
- Automatic file-window/directory/layout restoration and named workspace layouts, without replaying commands or AI conversations.
- Real PTY terminals, reconnectable views, detached background jobs, logs and process controls.
- Structured tools for ports, systemd services, storage analysis, project scripts, APT and existing containers.
- Real Linux Firefox and VS Code inside Solara windows, confirmed setup when missing, local Windows HTTP proxy forwarding and browser/editor link routing.
- Local image/video wallpapers, looping video, pause controls and extracted theme colors.
- Optional WSL Codex with account authorization or OpenAI/DeepSeek API configuration, scoped projects and explicit approvals.

![Solara desktop with Vim editor](images/desktop.png)

*The screenshot uses demonstration files and simulated status, not private projects or account data.*

## Run From Source

For a ready-to-run build, download the Windows x64 portable ZIP from the
[v0.1.0-alpha.2 prerelease](https://github.com/Bai-Zihan/solara-workspace/releases/tag/v0.1.0-alpha.2),
extract the entire folder and open `Solara.exe`. A separate Node.js installation
is not needed. See the bilingual [portable guide](PORTABLE.md). This is an
unsigned early preview, not a signed installer or automatic updater.

This preview includes the real Desktop folder, host controls and embedded Linux
applications listed above. See the bilingual [release notes](releases/v0.1.0-alpha.2.md).
The `main` branch may contain later changes; pushing source does not replace
existing Release attachments.

The tested target is Windows x64, WSL 2 Ubuntu, Python 3 in WSL, and Node.js 24 LTS on Windows. WSLg, systemd and a responding container engine are needed only for their corresponding features.

Run in **Windows PowerShell**:

```powershell
git clone https://github.com/Bai-Zihan/solara-workspace.git
cd solara-workspace/app
npm.cmd ci
npm.cmd run setup:codex
npm.cmd run desktop
```

The runtime setup downloads the pinned official Linux x64 Codex package and verifies its archive and file checksums. It does not require credentials, sign in, or make model requests. Skip it temporarily when developing only non-AI functionality.

For a portable Windows build, completely quit the existing client, then run:

```powershell
npm.cmd run desktop:package
```

Open `app/release/Solara-win32-x64/Solara.exe` and keep its entire folder together.
Maintainers can use `npm.cmd run desktop:release` from a clean committed tree
to create an isolated public build under `app/work/`, without replacing a local installation.

## Important Limits

This is early-stage software for a trusted local machine, not a hardened multi-user service. Do not expose its loopback bridge over a network. Home-bound file mutations and version checks reduce accidental changes but do not turn arbitrary shell/project code into safe code.

The editor handles UTF-8 files up to 1 MiB. Recovery drafts are local and are not automatically written to Linux or sent to AI. A disk-version conflict requires review before saving. Drafts are not a substitute for backups.

Terminal views can reconnect while their bridge remains alive. Fully quitting that bridge ends its terminals. Detached jobs survive bridge restarts while WSL runs, but not WSL shutdown or Windows reboot. Restoring a workspace never restarts ended processes or replays commands.

APT support targets Ubuntu/Debian-style distributions; the initial runtime bundle targets Linux x64. Firefox and VS Code use private embedded displays; explicitly chosen external Linux handlers still open separate WSLg windows. Container creation/Compose and advanced Linux operations remain available through CLI.

Native apps inherit supported enabled Windows loopback HTTP proxies at startup;
PAC, remote/authenticated and SOCKS-only proxies are not inherited. Reopen apps
after proxy changes. Login and OAuth approval remain user actions, and Windows
application defaults, VPN settings, firewalls and certificates are not changed.

Linux VS Code uses a private GNOME Keyring with a random unlock password protected
by Windows `safeStorage`, not an empty password or basic text encryption. The app
requests a normal close before stopping its credential service, allowing VS Code
to flush its state. Missing dependencies require confirmation. Existing in-memory
or unflushed sign-ins cannot be recovered; signing in once after setup may be
necessary. The encrypted `native-app-keys.bin` and Linux `credential-data` are
private local state, not source files or portable credentials. A standalone web
development bridge reports when native secure persistence is unavailable.

AI is optional and requires your own valid provider authorization. Account authorization is not an API key. Provider policies, available models, access and billing remain the provider's responsibility; Solara does not bypass them.

## Contributing And Licensing

Start with [Development](DEVELOPMENT.md), [Contributing](../CONTRIBUTING.md), and [Security](../SECURITY.md). The detailed guides currently use Simplified Chinese; application UI supports both languages.

Original source code, documentation and the new static Solara Dusk SVG wallpaper
use the [MIT License](../LICENSE). Third-party components retain their licenses,
including Apache-2.0 for Codex and separate licenses for its helpers. Legacy coast
artwork/videos are excluded from this release's source tree and portable bundle;
custom image and looping-video import remain available. See [Asset Provenance](ASSETS.md).
This is an independent project, not an official release by Microsoft, Ubuntu, OpenAI or DeepSeek.
