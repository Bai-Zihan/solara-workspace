# 架构与开发

## 结构

```text
app/
  src/                 React/TypeScript 桌面、窗口、编辑器、终端、GUI 工作流
  shared/              双语消息、窗口/历史/草稿 schema 与纯逻辑测试
  server/              Windows 回环桥接、HTTP/SSE、WSL Python 标准库 helpers
    bin/               固定 Codex manifest、上游许可证；runtime/ 由准备脚本生成
  desktop/             Electron 主进程、受限 preload、原生存储、打包与测试
  public/              自有图形标记与内置媒体；媒体许可另见 ASSETS.md
  dist/                构建产物，忽略
  release/             便携包，忽略
  work/                下载缓存和临时测试，忽略
docs/                  安装、使用、开发与素材文档
scripts/               公开仓库文件、凭据样式和文档链接检查
.github/workflows/     只读权限的基础 CI
```

运行路径：React renderer → 同源回环 HTTP/SSE → Windows Node utility process → `wsl.exe` → 当前发行版的 Python helpers → Linux 文件、PTY、进程或固定系统操作。

原生语言偏好、草稿与 API 配置使用窄范围 IPC，不能由网页传入任意宿主文件路径。renderer 禁用 Node，启用 context isolation 和 sandbox；不开放任意 Electron 对象。外部导航、弹窗和非内部网络请求受限制。AI 的模型网络由专用后端通道处理，不是给 renderer 放开任意网络。

内嵌 Firefox/VS Code 走单独的显示路径：私有 TigerVNC/Openbox 会话 → mode-0600 Unix socket → WSL 管道 → 检查来源和会话 capability 的回环 WebSocket → noVNC canvas。应用以普通 Linux 用户运行，保留原生 UI、沙箱与工作区信任，不是重写的网页应用。`server/embedded-apps.mjs` 管理生命周期，`server/embedded_apps.py` 管理私有图形会话；固定 Windows 电脑控制接口位于 `desktop/host-controls.mjs`。

`server/application-proxy.mjs` 和 `server/application_proxy.py` 为受支持的 Windows 本机 HTTP 代理提供有流控的 stdio 转发。新应用会话重新读取代理；不替换系统设置，也不在代理转发失败时静默改为直连。临时、桌面专属的链接处理器将 HTTP(S) 送到同发行版 Firefox，将 `vscode://` 送回 Linux Code；不保存 URL 到公共描述或工作区快照。

## 状态与生命周期

| 状态 | 存放位置/生命周期 |
| --- | --- |
| 窗口、最近文件、命名工作区、字号 | 原生 profile 的 renderer 存储；有版本 schema 与容量限制 |
| 原生编辑器草稿 | `%APPDATA%\Solara Workspace\editor-drafts`；distro/path 哈希文件名、原子写入、明确配额 |
| 原生语言与窗口配置 | 同一 profile 下 `language.json`、`window-state.json` |
| 已记住的 API key | 用户主动选择后写入 `ai-credentials.bin`，使用 Electron safeStorage；不允许明文回退 |
| 壁纸库 | 本机 IndexedDB；不会为取色上传到 provider |
| 终端 | 桥接存活期间的真实 Linux PTY；关闭界面不结束 shell |
| 独立后台任务 | `~/.local/state/solara/jobs`；元数据、滚动日志与退出状态 |
| Codex | `~/.local/state/solara/codex`；独立 runtime 与分 provider profile，不替换用户全局 Codex |
| 内嵌 Firefox/VS Code | `~/.local/share/solara-workspace/applications/`；应用配置与用户选择保留，私有显示和代理随所属客户端会话结束 |
| 原生应用密钥环 | Windows profile 中的 `native-app-keys.bin` 加密解锁密码；Linux VS Code profile 中 `credential-data/keyrings` 保存加密密钥环，不属于工作区恢复或公开源码 |

默认应用不是多用户隔离容器。可信本机进程仍属于威胁边界之外；更多限制见 [SECURITY.md](../SECURITY.md)。

工作区快照严格按字段白名单保存，不保存待执行命令、AI 提示、会话恢复请求或进程重启操作。恢复与任务执行必须保持分离。

## 本地开发

依赖与启动见 [INSTALLATION.md](INSTALLATION.md)。提交锁文件，使用 `npm.cmd ci` 复现依赖。当前 Node 开发基线为 24 LTS。

```powershell
cd app
npm.cmd test
npm.cmd run build
node ../scripts/check-publication.mjs
```

基础测试包括纯状态逻辑、本地 HTTP、请求限制、原生存储与权限检查、Vim 菜单优先级和双语文案审计。**基础 CI 的通过不代表真实 WSL、GUI、Docker 或在线模型已经验证。** 默认不下载 Codex，不读取账号，不调用模型。

### 真实 WSL 集成测试

仅在本机正常 Windows 环境、已有可用 Ubuntu、了解临时任务和服务的前提下启用：

```powershell
cd app
npm.cmd run setup:codex
$env:SOLARA_TEST_WSL = '1'
$env:SOLARA_TEST_SERVICES = '1'
$env:SOLARA_TEST_CODEX = '1'
$env:SOLARA_TEST_LONG = '1'
npm.cmd test
```

这些测试使用自己的临时目录、项目、任务和受控服务，清理自己创建的对象，不清空真实回收站，不重启已有数据库或容器。服务测试会用 WSL root 在 `/run/systemd/system` 创建独有临时单元。长测试越过 125 秒以检查终端/后台任务没有旧超时；Codex 测试只初始化隔离 runtime 并验证只读沙箱，不登录或发起模型请求。

运行后不要把这些环境开关长期设成全局。部分集成测试固定使用名为 `Ubuntu` 的发行版；不要把环境变量当作已经支持任意发行版的保证。GUI 交互、原生重启、IME 和模型在线测试应单独注明，不能用纯单元测试冒充。

仅验证代理传输可运行 `$env:SOLARA_TEST_WSL = '1'` 后的 `node --test server/application-proxy.integration.test.mjs`，无需模型账号或外网：测试使用本机临时 echo 服务检查多连接大数据、流控和 EOF。Linux 私有入口与启动参数测试可在 WSL 的 `app` 目录运行 `python3 -m unittest server/embedded_apps_test.py`，不启动真实图形应用、不登录账号。

同一 WSL 开关可运行 `node --test server/app-keyring.integration.test.mjs`，验证临时密钥环的合成凭据跨 D-Bus 重开恢复。安装真实图形依赖及 Linux VS Code 后，另设 `$env:SOLARA_TEST_NATIVE_APPS = '1'`，运行 `node --test server/vscode-storage.integration.test.mjs`；它使用独立配置和测试扩展验证真正的 VS Code SecretStorage 跨重开，不读取或登录真实账号。图形与密钥环依赖未就绪时不要启用此开关。

### GUI 测试建议

使用独立 Electron profile 和端口，不要覆盖真实 profile。演示和自动化尽量使用合成文件，界面截图不要出现真实项目、账号、进程环境或凭据。检查两种语言、窄窗口、Vim 普通/插入/可视状态、保存失败、磁盘冲突、草稿存储失败、刷新及意外退出。

## 配置入口

以下是开发/测试进程环境变量，不是普通 HTTP 参数；请勿将真实值写进仓库：

| 变量 | 用途 |
| --- | --- |
| `SOLARA_DESKTOP_PORT` | 原生桥接端口，默认 4173，限合法非特权端口 |
| `SOLARA_DESKTOP_USER_DATA` | 隔离原生测试 profile |
| `SOLARA_API_PORT` | 独立桥接监听端口；开发默认 4174，提供构建页面时默认 4173 |
| `SOLARA_ELECTRON_ZIP_DIR` | 官方 Electron ZIP 本地缓存目录 |
| `SOLARA_SOURCE_ROOT` | 打包后的 Solara 源码项目快捷入口定位 |
| `SOLARA_RUNTIME_STATE_DIR` | 隔离测试任务状态目录 |
| `SOLARA_FILES_TEST_HOME` | 隔离测试文件写入边界，不接受前端覆盖 |
| `SOLARA_AI_STATE_DIR` | 隔离 Codex 测试状态目录 |

高级内部配置和接口列表见 [app/README.md](../app/README.md)。不要在公开示例中填入个人路径或真实 key。

## 更新运行时与依赖

`npm.cmd run setup:codex` 只读取提交的固定 manifest，不跟随 latest。升级 Codex 是一个需要单独审查的变更：核实官方包来源、SHA-512、每个二进制 SHA-256、上游许可证和协议兼容性，再更新 manifest。不能只放宽校验让新版本通过。

生产依赖许可证通过 `desktop/prepare-notices.mjs` 从实际安装包收集，打包会重新生成 notices。升级依赖时一起审查锁文件和 notices。不要把下载的 Codex/Electron 运行文件、npm 缓存或完整便携包提交到 Git。

## 实现约定

- 复用现有 React、共享 schema 和受限后端 API，不为固定 GUI 操作拼接任意 shell。
- 新 UI 文案加入 `shared/locales`，同时提供英文、简体中文；文件名、代码和用户输入不参与翻译。
- Linux 侧变更保留 home 边界、身份/版本检查与确认。失败、部分完成、无权限和未连接必须如实显示。
- 新键位优先尊重 Vim 语义，不让 Windows 原生菜单抢走编辑器控制键；不把 Vim 模拟器写成支持完整外部 shell。
- 草稿、工作区、最近历史的读取必须防损坏、限容量，不能在恢复时自动执行命令或把旧草稿写回磁盘。
- 保护既有用户改动；涉及多模块行为时补单元和对应集成测试，并注明无法运行的验证。
