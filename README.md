# 研路 SciFlow 0.8.0

在同一个桌面工作区完成研讨、查新、试算、写作、内审和归档。圈选结果句后可核对数据行、引用和反例，修改经作者确认后保存到新版本。

**[v0.8.0 发布页](https://github.com/OmnixSI/SciFlow/releases/tag/v0.8.0)**　·　**[在线使用手册](docs/desktop-manual-v080.md)**　·　**[PDF 使用手册](docs/releases/0.8.0/SciFlow-0.8.0-Guide.pdf)**

## 下载桌面版

| 平台 | 安装包 | 安装方式 |
| --- | --- | --- |
| Windows x64 | [SciFlow-0.8.0.exe](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.8.0/SciFlow-0.8.0.exe) | 打开安装器，按向导为当前用户安装 |
| macOS 13 及更新版本 · Apple Silicon | [SciFlow-0.8.0.dmg](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.8.0/SciFlow-0.8.0.dmg) | 打开映像，将 SciFlow 拖进「应用程序」 |

登录有仓库访问权限的 GitHub 账号，在文件页点 **Download** 下载安装包。升级前备份完整研究目录，并对照 [SHA-256 校验清单](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.8.0/SHA256SUMS.txt)。Windows 包未签名，macOS 包采用临时签名，未经 Apple 公证。[构建与验收](docs/releases/0.8.0/README.md)

[![SciFlow 0.8.0 写作工作区。原句位于正文，右侧列出修改、数据行和作者决定。](docs/releases/0.8.0/writing.png)](docs/desktop-v080.md)

## 跟着两个练习试一次

打开「新建」中的 **逐句写作练习**。两个练习各用一个独立项目，默认使用本机规则，无需填写模型密钥。

1. **核对采样峰值**。点击「试着核对一句」，预览两份 CSV 的取值和来源。常规网格的最大采样点在 361.44 km/h，加密记录中较高的候选峰在 361.224 km/h。查看车速相差 0.216 km/h 的计算过程，再决定如何限定结论。
2. **对照相反证据**。用两份虚构教学摘录比较自选组和随机组。查看反例如何改变措辞，选择暂缓或拒绝，观察工作副本与正式稿的区别。

在自己的项目中，选句后点「核对」「改写」或「关联」。按需要授权材料、收件模型和预算。两路首答分别形成，随后自动完成质询、答复和建议。作者可编辑建议并核对新增来源。接受后，正文、逐句依据和新版本同时保存，原始版本可追溯。

正式提交与导出需先采用图件。无图的稿件也可暂存并逐句核对。[逐句写作与 AI 协作指南](docs/desktop-v080.md)

## 从一个可以算清楚的问题开始

> @原文核对 @反证审查 恒密度下，风速从 10 增至 20 m/s，动压如何变化？哪些条件会改变结果？

1. **分别听取意见。** 在「研讨」里点名专家，勾选材料，逐项检查交接内容。专家独立回答。展开回执可以并排读两份回答，继续追问，或把有分歧的部分另开方向。
2. **留下可复核的依据。** 选中公式原句，存入「保留夹」。高亮、核过原文、决定采用分别留痕。把采用的片段关联到稿件，来源更新时可以定位需要复核的段落。
3. **把疑问变成实验。** 在「查新与可行性」里比较相近工作、引文与反例，按研究对象、方法和指标记录差异。请 AI 提出候选方向和可推翻条件，再从数据权限、基线、资源和风险判断下一步。
4. **用计算检验解释。** 由研究者给出 CSV、公式、预测值与容差。本机独立算出动压比。密度比分别为 0.90、1.00、1.10 时，动压比为 **3.6、4、4.4**。相对目标 4，首尾两组都超出 5% 容差。模型评语和本机数值分开显示。
5. **写作与交付。** 沿六阶段路线核对输入、结果与本人判断。在「成果」里从图点回到数据行，准备 Word 审阅稿、讲稿版幻灯片和复算包。默认先审 Word，未自动生成 PDF。

[![研路六阶段研究路线](docs/releases/0.8.0/route.png)](docs/desktop-manual-v080.md)

### 保留桌面空间

- 左上角红键关闭、黄键最小化、绿键隐藏。窗口隐藏后可从读书鸽托盘图标恢复。侧栏可以折叠。
- 点击顶部进度岛，切换任务、待确认、阶段和用量。拖出或选择「拖出置顶」将它放到其他窗口上方。打开隐私模式可在分享屏幕时收起研究信息。
- 「设置与外观 → 外观」可选暖纸点阵、纯色背景、主题色、界面动效和系统透明材质。阅读原文、核查图表和输入文字时，内容区域始终使用实色底。[外观预览](docs/releases/0.7.0/appearance.png) · [长消息与附件](docs/releases/0.7.0/conversation.png)

## 复现高铁简支梁原题

从「算例复现」切换跨度、频率、车长、轴距、转向架中心距及阻尼。横轴统一使用无量纲速度比。在这组移动荷载模型下，**车长从 30.51 m 变到 30.52 m 时，两条共振带的峰值差变号**。点击端点可回到加密复算行。车长区间与模型假设一起报告，便于判断这一结果适用于哪些场景。

[![无量纲参数曲线和原始数据定位](docs/releases/0.8.0/bridge.png)](docs/bridge-reproduction.md)

[下载算例成果包](https://github.com/OmnixSI/SciFlow/raw/refs/tags/binaries-v0.7.0/SciFlow-0.7.0-Bridge.zip)　·　[复算说明](docs/bridge-reproduction.md)　·　[研究案例存档](docs/bridge-study/)

84 组参数共 50,484 个工况点。抽取 98 点用独立积分核查。成果包含 9 页可编辑 Word 稿、13 页带讲稿的 PPTX、CSV、矢量图、离线交互图和复算脚本。

## 在本机运行

桌面安装包内含 Electron 和本机 BGE 语义检索模型。使用本机规则和自己的文献库即可体验基础流程。生成式对话可在「模型连接」选择本机模型、Codex 或 DeepSeek。Claude Code 支持手动交接。生成模型、第三方账号及外部数据库权限由使用者提供。

在源码仓库根目录使用 Node.js 24。

```sh
npm ci --no-audit --no-fund
npm run prepare:semantic
npm run verify
npm start
```

运行 `npm run study:bridge -- ./dist/study` 可从原题重新计算。独立构建在各目标系统使用 `npm run dist:win` 或 `npm run dist:mac`。研究数据默认写入系统应用数据目录，可用 `SCIFLOW_WORKSPACE_DIR` 指定独立工作区。

## 旧版演示与下载

<details>
<summary>0.7.0 工作流视频与安装包</summary>

<a href="https://github.com/OmnixSI/SciFlow/raw/refs/tags/binaries-v0.7.0/SciFlow-0.7.0.mp4"><img src="docs/releases/0.7.0/SciFlow-0.7.0-Cover.png" width="944" alt="研路 SciFlow 0.7.0，和 AI 做研究，从提问到成稿。点击下载 96 秒功能演示"></a>

**[看 96 秒工作流演示](https://github.com/OmnixSI/SciFlow/raw/refs/tags/binaries-v0.7.0/SciFlow-0.7.0.mp4)**　·　[中文字幕](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.7.0/SciFlow-0.7.0.srt)　·　[使用手册](docs/desktop-v070.md)　·　[架构与产品对照](docs/workflow-design.md)　·　[界面和验证记录](docs/releases/0.7.0/)

影片用一组动压数据演示从提问到交稿的操作。全片配乐和中文字幕，无旁白。最后 19 秒展示一份高铁简支梁研究的图表、复算记录和可编辑成果。

### 0.7.0 安装包

| 平台 | 安装包 | 安装方式 |
| --- | --- | --- |
| Windows x64 | [SciFlow-0.7.0.exe](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.7.0/SciFlow-0.7.0.exe) | 打开安装器，按当前用户安装 |
| macOS 13 及以上 · Apple Silicon | [SciFlow-0.7.0.dmg](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.7.0/SciFlow-0.7.0.dmg) | 挂载磁盘映像，将 SciFlow 拖入「应用程序」 |

在 GitHub 文件页点 **Download** 获取原文件。安装包由这个仓库的 Git LFS 保存。升级前请先备份本地研究资料，并核对 [SHA-256](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.7.0/SHA256SUMS.txt)。Windows 包未签名，macOS 包为临时签名，未经 Apple 公证。两个包已解包核验，尚未在 Windows 或 Mac 实机上完成安装测试。

[0.7.0 发布说明](https://github.com/OmnixSI/SciFlow/releases/tag/v0.7.0)　·　[所有版本](https://github.com/OmnixSI/SciFlow/releases)　·　[查看构建与测试方法](docs/releases/0.7.0/README.md)

</details>

## 工具与资料

- [预装的 21 项科研技能](docs/academic-skills.md) · [绘图和系统依赖](docs/figure-skills.md) · [网页任务板与 MCP](docs/web-board.md)
- [0.6.0 暖纸点阵](https://github.com/OmnixSI/SciFlow/releases/tag/v0.6.0) · [0.5.4 文献检索与自动研究](docs/desktop-v054.md) · [本机知识库](docs/desktop-v040.md)
- [Hardanger Bridge 实测与评分](docs/hardanger/) · [早期高铁列车过桥演示与复测](https://github.com/OmnixSI/SciFlow/releases/tag/study-bridge-2026-12-12) · [双平台构建工作流](.github/workflows/desktop.yml)

源码许可见项目设置，随附技能保留各自上游许可。HarmonyOS Sans SC Black 字体版权 © 2021 Huawei Device Co., Ltd. [字体许可](ui/fonts/HarmonyOS-LICENSE.txt)
