# Solara Workspace

**把真实的 WSL 工作流，带进一个易用的 Windows 桌面客户端。**

[English](docs/README.en.md) · [安装与构建](docs/INSTALLATION.md) · [使用指南](docs/USER_GUIDE.md) · [架构与开发](docs/DEVELOPMENT.md) · [安全说明](SECURITY.md)

Solara 将图形化操作、真实 Linux 终端和可选的 Codex 助手放在同一张桌面上。常用操作可以点选完成，需要时也能直接输入 Linux 命令。

它是 **Windows 原生窗口中的 Electron 应用**，不是浏览器快捷方式；项目、进程、软件包和命令实际运行在本机的 WSL 中。它不是新的 Linux 发行版，也不是 GNOME/KDE 或 WSLg 的替代品。

> 当前为早期可用版本，主要面向 Windows x64 + WSL 2 Ubuntu。请先在非关键项目中试用，并为重要文件保留独立备份。仓库暂不提供签名安装器或自动更新。

![Solara 桌面与 Vim 编辑器](docs/images/desktop.png)

*界面示例使用演示文件和模拟状态，不包含真实项目、账号或密钥。*

## 可以做什么

| 功能 | 当前能力 |
| --- | --- |
| 桌面与多窗口 | 窗口拖动、缩放、最大化、全屏、托盘、Dock、快捷方式槽位调整、中英文界面 |
| 真实桌面目录 | XDG/`~/Desktop` 文件展示、右键新建文件与目录、默认打开方式、复制粘贴和槽位恢复 |
| 电脑控制 | 顶栏与设置中的音量、静音、硬件支持时的亮度、无线网络连接、蓝牙开关与配对；全屏入口与 F11；飞行模式及部分设备连接调用 Windows 系统页面 |
| 文件管理 | 真实 Linux 文件浏览、多选、复制剪切粘贴、内部拖放、右键新建与文本文件类型选择、默认打开方式、重命名、回收站和媒体预览 |
| 最近使用 | 按实际打开记录排序，支持重开、定位、移出记录和清空历史 |
| 编辑器 | Vim 优先键位、语法高亮、图形查找替换、跳转行号、字号、本地草稿恢复和磁盘版本冲突检查 |
| 工作区 | 自动恢复文件窗口、目录和布局，命名保存窗口组合；不会重放命令或 AI 对话 |
| 终端与任务 | 真实 PTY、交互程序、Ctrl+C、窗口重连、独立后台任务、日志和进程管理 |
| 操作中心 | 端口与归属程序、systemd 服务、磁盘用量、项目脚本的结构化 GUI |
| 应用与容器 | APT 搜索和依赖模拟、安装与更新、WSLg 启动、已有 Docker/Podman 容器控制 |
| 内嵌 Linux 应用 | 原生 Firefox、VS Code 在 Solara 窗口中显示；缺失时确认安装、本机 Windows HTTP 代理转发、网页与编辑器回调路由、加密登录存储 |
| 壁纸与主题 | 本地图片/视频导入、循环视频、静态回退、暂停控制、自动提取主题色 |
| 可选 AI | 内嵌 WSL Codex，支持账号授权、OpenAI/DeepSeek API 配置、项目范围与审批 |

**AI 不是基础功能的前提。** 文件管理、终端、操作中心、应用管理和容器操作不需要模型账号或 API key。真实 AI 能力需要你自己的有效授权和对应服务访问权限。

## 快速开始

**直接使用：**从 [v0.1.0-alpha.2 预览版](https://github.com/Bai-Zihan/solara-workspace/releases/tag/v0.1.0-alpha.2) 下载 Windows x64 便携 ZIP，完整解压后打开 `Solara.exe`。便携包不需要另装 Node.js；发布页附有 SHA-256 校验值。它是未签名的早期预览版，没有自动更新。详见[便携版指南](docs/PORTABLE.md)和[本版更新说明](docs/releases/v0.1.0-alpha.2.md)。

`v0.1.0-alpha.2` 已包含上表中的桌面目录、电脑控制和内嵌应用功能。后续 `main` 分支可能继续更新；推送源码不会自动替换既有 Release 附件。

**从源码启动：**先确认 Windows 上安装了 Git、Node.js 24 LTS，以及可以正常启动的 WSL 2 Ubuntu。Ubuntu 中需要 Python 3；包管理使用 APT，服务管理需要 systemd。内嵌 Firefox/VS Code 使用确认安装的私有图形组件；其他外部 Linux 图形应用使用 WSLg。

在 **Windows PowerShell** 中执行：

```powershell
git clone https://github.com/Bai-Zihan/solara-workspace.git
cd solara-workspace/app
npm.cmd ci
npm.cmd run setup:codex
npm.cmd run desktop
```

`setup:codex` 下载并校验固定版本的官方 Linux x64 Codex 运行时，不需要 API key，也不会登录账号或调用模型。运行文件较大，首次需要网络；已校验的本地文件会复用。仅查看和开发非 AI 功能时，可以暂不执行这一步。

构建便携桌面包：

```powershell
# 请先从托盘完全退出已有的 Solara，再执行打包。
npm.cmd run desktop:package
```

启动 `app/release/Solara-win32-x64/Solara.exe`，保留整个发布目录，不能只移动 EXE。可选运行 `npm.cmd run desktop:shortcuts` 创建桌面和开始菜单入口。完整前提、网络下载、构建限制与故障排查见[安装文档](docs/INSTALLATION.md)。

## 先了解这些边界

- **文件写入有范围**：可以浏览可读的 Linux 文件，但编辑、新建、重命名、剪切和回收站等变更限定在当前 Linux 用户的家目录内。内置编辑器处理不超过 1 MiB 的 UTF-8 文件。
- **恢复不等于重新执行**：工作区恢复窗口和路径，不会恢复已结束的进程，不会自动运行项目脚本、终端命令或 AI 任务。
- **终端和后台任务不同**：关闭终端视图不会结束 shell；完全退出其所属桥接服务会结束这些终端。独立后台任务可跨桥接重启保留，但不会跨 WSL 关闭或 Windows 重启存活。
- **草稿不是备份系统**：恢复草稿保存在本机；显示保存失败时不要直接退出。磁盘版本改变后需先核对再保存。草稿不会自动写回 Linux，也不会自动发送给 AI。
- **只用于本机**：桥接只监听回环地址。不要进行公网映射、反向代理发布，或把本机桥接当作远程多用户服务。
- **图形应用有两种路径**：Firefox/VS Code 使用私有显示会话嵌入 Solara；明确选择外部 Linux 处理器的其他应用仍使用自己的 WSLg 窗口，不会自动全部嵌入。

## 文档导航

- [安装、开发启动与 Windows 打包](docs/INSTALLATION.md)
- [文件、Vim、工作区、终端、软件和 AI 使用指南](docs/USER_GUIDE.md)
- [代码结构、状态存储、测试和开发约定](docs/DEVELOPMENT.md)
- [安全边界与漏洞反馈](SECURITY.md)
- [参与贡献](CONTRIBUTING.md)
- [第三方组件与媒体来源](docs/ASSETS.md)
- [详细技术参考与接口列表](app/README.md)

## 验证

```powershell
cd app
npm.cmd test
npm.cmd run build
node ../scripts/check-publication.mjs
```

基础测试不要求 WSL、账号或密钥；真实 WSL 集成测试需要明确开启，详见[开发文档](docs/DEVELOPMENT.md)。GitHub Actions 在 Windows 和 Linux 上运行基础测试、前端构建和公开文件检查，不会使用你的账号或调用模型。

## 许可

原创程序代码、文档和本版默认 `Solara Dusk` SVG 壁纸采用 [MIT License](LICENSE)。第三方组件保留各自上游许可；官方 Codex 使用 Apache-2.0，其辅助程序有各自许可证。旧海边图片和视频不在本版源码树或便携包中，用户仍可导入自己的图片和循环视频。来源与使用边界见[素材说明](docs/ASSETS.md)。本项目不是 Microsoft、Ubuntu、OpenAI、DeepSeek 或其他产品的官方发行版。
