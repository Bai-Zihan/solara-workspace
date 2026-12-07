# Solara Workspace: Windows x64 Portable Preview

## 简体中文

这是早期预览版，不是签名安装器。请从
[官方仓库的 Releases](https://github.com/Bai-Zihan/solara-workspace/releases)
下载，并用发布页的 `SHA256SUMS.txt` 校验 ZIP。

1. 需要能正常启动的 WSL 2 Ubuntu，发行版中需要 Python 3。推荐 Windows 11 x64 和 Ubuntu 24.04。
2. 将 ZIP **完整解压到本机目录**，再打开文件夹中的 `Solara.exe`。不要在 ZIP 预览里运行，也不要只移动 EXE。
3. 便携包包含 Electron 和固定版本的官方 Linux x64 Codex 运行文件，不需要另装 Node.js。
4. AI 完全可选。包内没有发布者的登录信息、API key 或项目；使用 AI 时需登录你自己的账号或填入自己的 key。
5. 关闭窗口会隐藏到托盘。完全退出请使用托盘菜单；会结束该桥接的终端，不会关闭 WSL、Docker 或数据库。

默认是本项目原创的静态 `Solara Dusk` 壁纸。设置中可导入自己的图片或 MP4/WebM 视频，图片上限 30 MiB，视频上限 25 MiB。导入和取色在本机进行，视频静音循环。

配置、壁纸和恢复草稿保存在 `%APPDATA%\Solara Workspace`，不在 EXE 旁。它不是“用户数据全部写在 U 盘”的模式。升级前先处理未保存内容，从托盘完全退出旧客户端；将新包解压到新目录，不要覆盖正在运行的程序。没有自动更新。

当前内置编辑器适用于不超过 1 MiB 的 UTF-8 文件，文件修改通常限定在 Linux 用户家目录内。工作区恢复窗口，不自动重放命令。恢复草稿不是独立备份。请先在非关键项目中试用。

Windows 可能提示发布者未知。本版本没有代码签名；请自行核对来源和校验值，不要禁用 SmartScreen、Defender 或 Electron 沙箱。本应用不是 Microsoft、Ubuntu、OpenAI 或 DeepSeek 的官方发行版。

## English

This is an unsigned, early Windows x64 portable preview, not an installer.
Download from the repository's Releases page and compare the ZIP's SHA-256
against `SHA256SUMS.txt` before extracting.

1. Set up a working WSL 2 Ubuntu distribution with Python 3. Windows 11 x64 and Ubuntu 24.04 are recommended.
2. Extract the **entire ZIP** to a local folder, then open `Solara.exe`. Do not run inside an archive or move only the EXE.
3. Electron and the pinned official Linux x64 Codex runtime are included. A separate Node.js installation is not required.
4. AI is optional. No publisher login, API key, personal profile or project is included. Authorize your own account or enter your own provider key to use AI.
5. Closing the window hides it to the tray. Fully quit using the tray menu; this ends that bridge's terminals, not WSL, Docker or databases.

The original MIT-licensed Solara Dusk SVG is the static default wallpaper.
Settings can import local images (up to 30 MiB) or muted looping MP4/WebM video
(up to 25 MiB). Import and theme sampling happen locally.

Preferences, wallpaper storage and recovery drafts live in
`%APPDATA%\Solara Workspace`, not beside the executable. Before upgrading,
handle unsaved work and fully quit the old client. Extract each version into
a new folder. There is no automatic updater.

The editor handles UTF-8 files up to 1 MiB. File mutations are generally limited
to the current Linux user's home. Workspace recovery restores views, never
replays commands. Drafts are not backups. Try non-critical projects first.

Keep Windows protection and the Electron sandbox enabled. Verify provenance
and hashes before deciding whether to run unsigned software. This is an
independent project, not an official Microsoft, Ubuntu, OpenAI or DeepSeek product.

## Licenses And Sources

Solara code, original documentation and the new Solara Dusk artwork use the
MIT license in `LICENSE`. Third-party licenses are not replaced by MIT.
Electron's `LICENSE.electron.txt` and `LICENSES.chromium.html` remain beside the
executable. UI dependency notices are in
`resources/app/desktop/assets/THIRD-PARTY-NOTICES.txt`.
Codex's Apache-2.0 license, upstream NOTICE and helper licenses are in
`resources/app/server/bin/`. In particular bubblewrap retains its LGPL terms.

The release supplies `codex-0.174.0-source.tar.gz`, the unmodified upstream
source archive for commit `2d42293d1d32079068f1e4ed8aa70fdbf146ec01`, including
the vendored bubblewrap source and build scripts. The runtime helper binaries
are unmodified and checksum-verified against `codex-manifest.json`.
The archive is a source companion for developers, not something to install.

Ripgrep source: https://github.com/BurntSushi/ripgrep/tree/669cb4c755db20b26c3af3d923c042ae224c7496

Build identity is recorded in `BUILD-INFO.json`. Report bugs without credentials,
private files or a copy of your user profile:
https://github.com/Bai-Zihan/solara-workspace/issues
