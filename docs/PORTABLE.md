# Solara Workspace: Windows x64 Portable Preview

## 简体中文

这是早期预览版，不是签名安装器。请从
[官方仓库的 Releases](https://github.com/Bai-Zihan/solara-workspace/releases)
下载，并用发布页的 `SHA256SUMS.txt` 校验 ZIP。

1. 需要能正常启动的 WSL 2 Ubuntu，发行版中需要 Python 3。推荐 Windows 11 x64 和 Ubuntu 24.04。
2. 将 ZIP **完整解压到本机目录**，再打开文件夹中的 `Solara.exe`。不要在 ZIP 预览里运行，也不要只移动 EXE。
3. 便携包包含 Electron 和固定版本的官方 Linux x64 Codex 运行文件，不需要另装 Node.js。
4. AI 完全可选。包内没有发布者的登录信息、API key 或项目；使用 AI 时需登录你自己的账号或填入自己的 key。
5. 关闭窗口会隐藏到托盘。完全退出请使用托盘菜单；会结束该桥接的终端和内嵌应用，不会关闭 WSL、Docker 或数据库。请先保存 Firefox、VS Code 和编辑器中的内容。

Firefox 和 VS Code 可在 Solara 内使用 Linux 版，缺少应用或私有显示组件时会先列出安装计划，再由你确认。Windows 版 VS Code 不会被替换。Linux VS Code 的登录保存需要 GNOME Keyring、libsecret 等组件；随机解锁密码由 Windows 本机加密保护，不使用空密码或 `basic` 存储。首次升级后可能需要重新登录一次，Solara 不会代替你完成账号授权。

默认是本项目原创的静态 `Solara Dusk` 壁纸。设置中可导入自己的图片或 MP4/WebM 视频，图片上限 30 MiB，视频上限 25 MiB。导入和取色在本机进行，视频静音循环。

配置、壁纸和恢复草稿保存在 `%APPDATA%\Solara Workspace`，不在 EXE 旁。它不是“用户数据全部写在 U 盘”的模式。升级前先处理未保存内容，从托盘完全退出旧客户端；将新包解压到新目录，不要覆盖正在运行的程序。没有自动更新。

同机升级时保留上述配置目录和 Linux 应用 profile，尤其不要删除 `native-app-keys.bin` 或 `credential-data`。密钥环需要对应的 Windows 解锁能力；这些私人数据不属于发行包，也不能当作可跨电脑使用的登录凭据公开或转发。桌面上的普通文件位于真实的 Linux XDG 桌面目录或 `~/Desktop`，不在便携包内。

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
5. Closing the window hides it to the tray. Fully quit using the tray menu; this ends that bridge's terminals and embedded apps, not WSL, Docker or databases. Save Firefox, VS Code and editor changes first.

Linux Firefox and VS Code can run inside Solara. Missing applications or private
display dependencies are listed for confirmation before installation. Windows
VS Code is not replaced. Persistent Linux VS Code sign-in requires GNOME Keyring
and libsecret; a random unlock password is protected by native Windows encryption,
never an empty password or `basic` storage. Signing in once after upgrading may
be necessary. Account authorization remains your action.

The original MIT-licensed Solara Dusk SVG is the static default wallpaper.
Settings can import local images (up to 30 MiB) or muted looping MP4/WebM video
(up to 25 MiB). Import and theme sampling happen locally.

Preferences, wallpaper storage and recovery drafts live in
`%APPDATA%\Solara Workspace`, not beside the executable. Before upgrading,
handle unsaved work and fully quit the old client. Extract each version into
a new folder. There is no automatic updater.

Keep this profile and the Linux app profile when upgrading on the same computer,
including `native-app-keys.bin` and `credential-data`. These are private user data,
not release assets or portable credentials; the keyring requires the matching
Windows unlock capability. Ordinary desktop files use the real Linux XDG desktop
directory or `~/Desktop`, not the application bundle.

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
