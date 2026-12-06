# 参与贡献

欢迎报告问题和提交聚焦的改进。较大界面改版、协议变更或破坏兼容的工作，请先用 Issue 说明目标和使用场景。

## 准备

1. 阅读 [安装文档](docs/INSTALLATION.md)、[开发文档](docs/DEVELOPMENT.md) 和 [安全说明](SECURITY.md)。
2. 从 `main` 建立自己的分支，在 Windows + 独立测试 profile 中验证真实桌面行为。
3. 仅在需要验证 AI runtime 或完整桌面包时运行 `npm.cmd run setup:codex`。普通单元测试和 UI 构建不需要账号或 key。

提交前，在 `app/` 中执行：

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
node ../scripts/check-publication.mjs
```

公开文件检查读取 Git 的暂存版本；检查新改动前请先暂存本次准备提交的文件。它不能替代人工检查，也不会扫描或上传未暂存的私人工作目录。

## Pull Request

- 说明用户可见变化、必要的行为取舍、验证命令和仍未验证的场景。
- 修复应附带对应测试。涉及 Windows、WSL、GUI 或模型在线请求时，请分别说明验证，不能把 mock 通过等同于真实系统验证。
- 固定 UI 文案同时维护简体中文、英文；不翻译用户内容、路径和代码。
- 不取消权限确认、home 边界、文件版本检查、renderer 沙箱或官方运行时校验来使测试通过。
- 不提交运行包、下载缓存、账号、日志、个人路径、真实项目截图或恢复草稿。
- 修改依赖时提交锁文件并核对第三方 notices；新增媒体必须说明来源和再分发许可。

问题报告请附版本/提交、平台、复现步骤、期望结果与已脱敏的日志。不要为了反馈问题上传整个 profile。涉及安全风险时使用 [SECURITY.md](SECURITY.md) 的私密流程。

提交你拥有或有权贡献的代码与文档；除明确标注的第三方组件和媒体外，贡献按仓库 MIT 许可提供。不要求提交者签署 CLA。
