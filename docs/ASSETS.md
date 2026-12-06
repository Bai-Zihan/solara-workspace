# 第三方组件与素材

## 代码许可范围

根目录 [MIT License](../LICENSE) 用于 Solara 原创程序代码和原创文档，不替换第三方许可证，不对壁纸/视频授予额外再分发权，也不授予第三方商标权。

主要第三方代码包括 React、CodeMirror、CodeMirror Vim、xterm.js 与 Electron。实际生产依赖版本以 `app/package-lock.json` 为准，其许可证原文收集于 [THIRD-PARTY-NOTICES.txt](../app/desktop/assets/THIRD-PARTY-NOTICES.txt)，打包时从已安装依赖重新生成。Electron 自身的许可证随其官方运行目录一并分发。

## Codex 运行时

- 上游：[openai/codex](https://github.com/openai/codex)。
- 当前固定版本：`0.174.0`，目标 `x86_64-unknown-linux-musl`。
- 下载来源：官方 `@openai/codex` npm Linux x64 包。
- 归档完整性与各文件校验：[codex-manifest.json](../app/server/bin/codex-manifest.json)。
- 上游 Apache-2.0 许可原文：[CODEX-LICENSE.txt](../app/server/bin/CODEX-LICENSE.txt)。

运行文件不在 Git 中。`npm run setup:codex` 下载并验证；完整桌面包会包含验证后的文件和许可证。Linux runtime 中随包附带的辅助程序仍受各自适用的上游许可约束，不能把 Solara 的 MIT 解释为将它们重新授权。

## 壁纸和视频

| 路径 | 已记录的来源与处理 |
| --- | --- |
| `app/public/solara-wallpaper.png` | Solara Coast 项目内海边插画原图；本地记录未提供独立的公开再分发授权文本 |
| `app/public/wallpapers/solara-coast-loop-v1.mp4` | 以该原图为参考、经项目所有者授权在 Canva 生成的动画衍生版本 |
| `app/public/wallpapers/solara-coast-loop-slow-v2.mp4` | 离线减速、插帧、循环边界处理后的 720p 版本 |
| `app/public/wallpapers/solara-coast-loop-hd-v3.mp4` | 离线增强至 1920×1080、30 FPS 的版本；不是原生 1080p 摄影或原生分辨率生成 |

现有项目记录表明动画生成于 2026-12-03，使用上述原图作为场景参考；增强流程使用 [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN)。增强模型、构建工具和生成工程未放入本仓库，播放时不执行增强或插帧。

**这些媒体不属于 MIT 授权范围，也没有在这里补授一个未经核实的新许可证。** 公开可见不等于可以再授权、销售或任意再分发。打算再分发、商用或制作派生发行包时，请自行确认原图、生成服务输出与衍生版本的适用权利；不明确时替换成你自己有权使用的素材。保留相同文件路径和视频格式即可更换内置媒体，用户也可在应用内导入自己的壁纸。

## 图标与截图

`app/public/solara-mark.svg`、Solara 自身的程序化图标和对应原生图标资产是本项目实现的一部分，适用代码的 MIT 许可；其中不包含第三方产品商标权的授权。

`docs/images` 截图由项目演示界面生成，使用模拟状态和合成文件，不包含真实账号、项目或密钥。截图中显示的壁纸仍遵循上面的媒体边界，不能因截图位于文档目录就认为其所有可见素材都获得 MIT 授权。
