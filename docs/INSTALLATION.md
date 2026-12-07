# 安装与构建

## 支持范围

当前验证的桌面平台是 Windows x64，后端是 WSL 2 Ubuntu。源码的基础测试和前端构建也可在 Linux 上运行，但这不代表已经提供 Linux/macOS 桌面发行包。

| 依赖 | 用途 |
| --- | --- |
| Windows 10/11 上可用的 WSL 2 Ubuntu | 执行 Linux 文件、终端、软件和项目操作；推荐 Windows 11 与 Ubuntu 24.04 |
| Windows Git 与 Node.js 24 LTS | 克隆、安装依赖、开发和打包；便携包运行时不需要单独安装 Node.js |
| Ubuntu 中的 Python 3 | 标准库桥接、PTY 与文件操作；完整 Codex 集成测试需要 Python 3.11+ 的 `tomllib` |
| APT | Ubuntu 软件管理；其他包管理器尚未实现 |
| systemd | 可选，服务管理与日志 |
| WSLg 和相应文件打开器 | 可选，启动 Linux GUI 应用及默认关联应用 |
| 正在响应的 Docker/Podman 引擎 | 可选，容器管理；仅有命令行程序不代表引擎可用 |

在 PowerShell 中检查 WSL：

```powershell
wsl --list --verbose
wsl -d Ubuntu -- python3 --version
```

如发行版名称不同，请替换命令中的 `Ubuntu`。图形化 APT 功能针对 Ubuntu/Debian 系；目前没有宣称所有 WSL 发行版兼容。基础安装参见 [Microsoft WSL 文档](https://learn.microsoft.com/windows/wsl/install)，图形应用前提参见 [WSLg 文档](https://learn.microsoft.com/windows/wsl/tutorials/gui-apps)。不要仅为运行 Solara 随意修改已有数据库或服务配置。

## 下载便携预览版

从 [v0.1.0-alpha.1 发布页](https://github.com/Bai-Zihan/solara-workspace/releases/tag/v0.1.0-alpha.1) 下载 `Solara-0.1.0-alpha.1-win-x64.zip`，按发布页 `SHA256SUMS.txt` 核对，然后完整解压并打开 `Solara.exe`。运行便携包不需要 Git 或 Node.js，仍需已配置好的 WSL 2 Ubuntu 和 Python 3。

这是未签名的早期预览版，不是安装器；没有自动更新，也不要求更改 Windows 安全设置。源码 ZIP 和 `codex-0.174.0-source.tar.gz` 是开发者源码，不是可运行客户端。更多说明见[便携指南](PORTABLE.md)。

## 从干净源码启动

在 **Windows PowerShell** 中：

```powershell
git clone https://github.com/Bai-Zihan/solara-workspace.git
cd solara-workspace/app
npm.cmd ci
npm.cmd run setup:codex
npm.cmd run desktop
```

依赖安装会下载 Electron。`setup:codex` 会从固定的官方 npm URL 下载 Linux x64 Codex 包，校验归档 SHA-512 和各运行文件 SHA-256，再安装到 `app/server/bin/runtime/`。这个生成目录不会进入 Git。已验证的运行文件会直接复用；下载、校验失败会明确报错，不会跳过校验继续使用。

不使用 AI 的开发者可以暂时省略 `setup:codex`。完整桌面包需要准备运行时，打包前会检查文件完整性。该准备步骤只安装固定运行文件，不登录任何账号，不读取你现有的 Codex 登录，不进行模型请求。

`app/start-solara.cmd` 优先打开已有便携包；没有便携包时安装缺失的前端依赖并运行源码客户端。第一次使用完整 AI 功能前仍需执行运行时准备步骤。源码启动必须在 Windows 侧进行，Linux 项目命令则在客户端里的 WSL 终端执行。

## 构建便携包

从托盘菜单 **完全退出 Solara**，然后在 `app/` 下执行：

```powershell
npm.cmd ci
npm.cmd run setup:codex
npm.cmd run desktop:package
```

产物：`app/release/Solara-win32-x64/Solara.exe`。

- 这是便携目录，不是安装器；分发和移动时保留整个目录。
- 打包会替换生成的 `app/release/Solara-win32-x64/`，不会迁移或删除你的 Linux 项目。
- 用户配置在 `%APPDATA%\Solara Workspace`，不在发布目录中。备份/卸载时请区分配置、草稿与源码。
- `npm.cmd run desktop:shortcuts` 可创建桌面、开始菜单快捷方式，不会覆盖指向其他程序的同名快捷方式。
- 必须在正常 Windows 用户环境中打包。打包器会拒绝 AppContainer，避免生成带错误访问属性、在 ICU 初始化前退出的运行文件。
- 无显示环境可先运行 `npm.cmd run build`，再执行 `node desktop/package.mjs --reuse-icon`，复用已经验证的 PNG/ICO。修改项目图标后仍需正常重新生成。

可通过 `SOLARA_ELECTRON_ZIP_DIR` 指向本地官方 Electron ZIP 所在目录，减少重新下载。不要使用来源不明的运行包替代，也不要关闭 Defender、SmartScreen 或 Electron 沙箱来解决打包问题。

维护者准备公开发行时使用 `npm.cmd run desktop:release`，要求源码已提交且工作区干净。它把前端构建到 `app/work/public-dist`、客户端构建到 `app/work/public-release-<版本>/Solara-win32-x64/`，不会覆盖 `app/release/` 的本机客户端。公开包只记录仓库和确切 commit，不包含构建者的绝对源码路径；附带构建信息、使用指南与许可，并检查运行时校验、素材白名单和敏感文件。上传时还需提供上游源码伴随归档和 ZIP 校验值，并单独验证解压后的客户端。

## 浏览器开发模式

普通用户使用桌面客户端；浏览器模式仅保留给开发和界面测试。

在 `app/` 下打开两个 PowerShell：

```powershell
# 终端 1：开发桥接，默认 4174。
npm.cmd run api
```

```powershell
# 终端 2：前端，默认 5173，/api 代理至 4174。
npm.cmd run dev
```

打开 `http://127.0.0.1:5173`。`npm.cmd start` 是提供构建后页面的桥接模式，默认 4173，不等于启动桌面客户端。浏览器开发 profile 与原生客户端 profile 不同，壁纸、窗口历史与草稿不会自动互相迁移。API key 原生配置依赖受限 Electron IPC，不是普通网页登录表单。

## 常见问题

### 双击没有窗口

先检查托盘，已有实例可能被隐藏。再次启动同一客户端会尝试唤起主窗口。检查 `%APPDATA%\Solara Workspace\bridge.log`，反馈前删去任何个人信息。不要上传整个用户 profile。

若日志尚未产生且运行环境报 ICU 访问错误，退出客户端后在正常 Windows 环境重新构建整个便携目录。不要仅替换 EXE 或改系统防护设置。

### Windows 提示发布者未知

当前没有代码签名证书。请自行核对来源和构建过程；本项目不会自动点击安全提示，也不要求禁用系统防护。

### 本地端口被占用

原生客户端默认使用 4173。兼容的 Solara 桥接可以复用，无关监听者会触发错误，不会被自动结束。不要盲目结束占用端口的其他项目。

### WSL 或 GUI 应用不可用

先确认目标发行版能从 `wsl` 启动，Python 存在，GUI 场景具备 WSLg。默认应用打开还需要安装相应 Linux 程序和 GIO/xdg-open 文件关联。系统没有相关能力时，Solara 会显示不可用，而不是伪造成功。

### 容器面板有内容，但 Ubuntu 中没有 docker socket

面板可能明确显示 Docker Desktop Windows 回退上下文。它与 Ubuntu 原生 `/var/run/docker.sock` 不是同一条连接。需要原生 CLI 和 Linux 路径挂载时，在 Docker Desktop 中单独启用目标 WSL 发行版集成；应用集成设置可能需要重启 Docker，请先检查正在运行的工作负载。

### AI 无法使用

检查运行时准备步骤、所选 WSL 发行版和该 provider 的授权状态。账号登录与 API key 是不同通道，Solara 的专用 Linux profile 与 Windows Codex 也不同。地区、模型、配额和服务访问错误需要按 provider 的规则处理，不能通过重填 key 假装解决。基础桌面功能仍可单独使用。
