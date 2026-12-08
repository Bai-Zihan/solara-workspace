# 第三方组件与素材

## 代码与原创图形

根目录 [MIT License](../LICENSE) 用于 Solara 原创代码、原创文档、程序化图标和本版新增的 `app/public/solara-dusk.svg`。这张静态矢量背景由项目直接编写，以暗梅紫、暖琥珀和炭灰构成抽象暮色地形，不使用旧海边图片、视频、外部图像或外部字体。

`app/public/solara-mark.svg` 和对应原生图标也属于项目原创实现。MIT 不替换第三方许可证，不授予第三方商标权，不为用户导入的媒体补授许可。

## UI 与 Electron

生产依赖版本以 `app/package-lock.json` 为准。React、CodeMirror、CodeMirror Vim、xterm.js、noVNC、ws 等实际安装依赖的许可证全文由打包脚本收集到 [THIRD-PARTY-NOTICES.txt](../app/desktop/assets/THIRD-PARTY-NOTICES.txt)。Electron 的 `LICENSE.electron.txt` 和 `LICENSES.chromium.html` 保留在便携目录中。

## 第三方应用标识

内嵌 Firefox 和 Visual Studio Code 保留未修改的官方图标，用于识别对应应用，不属于 Solara 品牌或 MIT 授权的原创图形。Mozilla、Microsoft 的商标及其他权利仍归其各自所有者；不表示合作、赞助或背书。

来源、SHA-256 和上游品牌规范链接见 [app-icons/manifest.json](../app/public/app-icons/manifest.json)，随源码和构建保留 [NOTICE.txt](../app/public/app-icons/NOTICE.txt)。应用本体不在仓库中，通过确认后的官方安装流程获取。

## Codex 与辅助程序

- 官方 [openai/codex](https://github.com/openai/codex) `0.174.0`，目标 Linux x64 musl。
- 下载、归档完整性与运行文件校验：[codex-manifest.json](../app/server/bin/codex-manifest.json)。
- Apache-2.0 全文：[CODEX-LICENSE.txt](../app/server/bin/CODEX-LICENSE.txt)。
- 上游 NOTICE、Ratatui、ripgrep、PCRE2、bubblewrap、V8 等许可证保留在 [notices/manifest.json](../app/server/bin/notices/manifest.json) 列出的文件中，记录来源与 SHA-256；不将这些组件重新授权为 MIT。
- bubblewrap 保留 LGPL 条款。发布页同时提供 `codex-0.174.0-source.tar.gz`，为上游 commit `2d42293d1d32079068f1e4ed8aa70fdbf146ec01` 的原始源码归档，其中包含 vendored bubblewrap 与构建脚本。
- 运行二进制不在 Git 中，由 `npm run setup:codex` 下载并校验。便携包只含 manifest 列出的固定运行文件，不附带 voice runtime、用户账号、API key 或个人 profile。

上游源码的 `Cargo.lock`、Bazel 配置和依赖来源记录用于进一步检查构建依赖；源码归档不是另一个可直接安装的应用。上述许可证不改变第三方服务自身的账号、使用政策或计费规则。

## 旧海边素材

仓库初始历史中曾包含 `solara-wallpaper.png` 和三个 `solara-coast-loop` 视频。已有记录没有明确的公开再分发授权文本，因此从 `v0.1.0-alpha.1` 当前源码树和所有生产构建中移除，未重新授予任何许可。

这次没有重写既有 Git 历史；历史提交中的可见性不代表这些媒体获得 MIT 授权。已有本地副本和旧客户端不会因源码更新被主动删除。用户可以在应用中导入自己有权使用的图片或循环视频，导入不会自动上传。

生产构建关闭 Vite 的整目录 public 复制，只复制 `desktop/release-policy.mjs` 中的原创素材与带来源记录的应用标识白名单。即使开发机仍保留旧媒体或其他未跟踪文件，也不会自动被装进发行包。

## 截图

本版 `docs/images` 截图使用原创 Solara Dusk 背景、合成文件和模拟系统状态，不包含真实账号、项目或密钥。它们展示界面，不作为在线 AI 或所有 Linux 环境已经通过验证的证明。
