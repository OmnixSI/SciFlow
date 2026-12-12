# SciFlow · 研路

SciFlow 是面向 Windows 和 macOS 的本地科研工作台。把文献原文、证据卡、实验数据、稿件与每次修订放在同一个项目里，沿着六个阶段跟踪研究进度与依据。

<a href="https://github.com/OmnixSI/SciFlow/raw/refs/tags/binaries-v0.6.0/SciFlow-Tour.mp4"><img src="docs/releases/0.6.0/SciFlow-Cover.png" width="840" alt="SciFlow 研路，从选题到交稿。点击下载 72 秒功能演示"></a>

**[下载功能演示 · 72 秒 MP4](https://github.com/OmnixSI/SciFlow/raw/refs/tags/binaries-v0.6.0/SciFlow-Tour.mp4)** · [中文字幕](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.6.0/SciFlow-Tour.srt) · [封面](docs/releases/0.6.0/SciFlow-Cover.png)

跟随一个风速与动压的教学项目，新建项目、导入原文、连接方法卡、对照数据行、展开会话回执，再把经过内审的稿件导出和归档。片尾展示高铁简支梁算例的无量纲图、Word 稿和答辩幻灯片。

## 下载 0.6.0

| 系统 | 软件包 | 使用方式 |
| --- | --- | --- |
| Windows x64 | [下载便携 EXE](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.6.0/SciFlow-0.6.0-Windows-x64.exe) | 下载后双击运行 |
| macOS 13+ · Apple Silicon | [下载 ZIP](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.6.0/SciFlow-0.6.0-macOS-arm64.zip) | 用系统归档实用工具解压，再打开 SciFlow.app |

软件包由此仓库的 Git LFS 提供。打开文件页后点击 **Download**。

Windows 便携版未作 Authenticode 签名。macOS 包使用临时签名，未经 Apple 公证。两端已核对包结构、架构和应用资源，尚未在 Windows 或 Mac 实机验证启动。更新前可备份本地研究资料。

[发布说明与源码](https://github.com/OmnixSI/SciFlow/releases/tag/v0.6.0) · [SHA-256 校验值](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.6.0/SHA256SUMS.txt) · [其他版本](https://github.com/OmnixSI/SciFlow/releases)

## 0.6.0 新功能

- 打开「设置 → 外观」，选择「暖纸点阵」。可独立切换点阵或纯色、自选主题色，在右侧预览消息与附件。「保存外观」写入本地工作区。「取消」或离开外观页会放弃未保存的预览。「模型连接」在设置的另一页签。[外观截图](docs/ui/warm/01-warm-settings.png)
- 在项目左侧打开「研究会话」，选择阶段和会话。按 Enter 发送，Shift + Enter 换行。公式、代码、引文与表格在本地渲染。展开回执查看采用的输入、Skill 和来源。可预览或另存对应版本的 CSV、文献附件。扫描型 PDF 可能需要另存后查看。使用「阶段工具」继续编辑方案、图件或稿件。[会话截图](docs/ui/warm/02-conversation-start.png)
- 「模块库」包含六个原有主技能和十五个新增学术技能。按工作阶段选择一项主技能和最多两项辅助技能。变更会使依赖旧组合的阶段成果待复核。写作默认加入反防御性写作，另有实验设计、同行评阅、报告和返修工具。[技能调研与选择](docs/academic-skills.md) · [绘图工具与系统要求](docs/figure-skills.md)
- 从「证据化写作」或「返修与归档」导出本次审阅材料。Word 稿、幻灯片、CSV、画图脚本和引用依据共用稿件与图件版本。作者先审阅 Word，导出过程不生成 PDF。

使用 Node.js 24 在仓库根执行 `npm ci`。运行 `npm run prepare:semantic` 校验本地检索模型，随后执行 `npm run verify` 和 `npm start`。如需在独立工作区复查主题，在图形会话里先执行 `npm run build:ui`，再运行 `node tools/appearance-smoke.mjs <Electron 或 SciFlow 可执行文件路径> <截图目录>`。脚本使用简支梁仿真数据及本地回填的示例对话。

运行 `npm run study:bridge -- <输出目录>` 可从原题重新计算 84 组参数，生成无量纲图、可编辑 Word、讲稿版 PPTX、独立积分记录、离线交互图和复算脚本。[原题验收与复算指南](docs/bridge-reproduction.md)

## 0.5.4 功能回顾

- **搜文献并自动生成证据卡。** 检索开放来源，读取可用的 PDF 或网页正文，也可关联本地 PDF 目录。原件、DOI、摘录和页码或段落定位一并保存到本机知识库。找不到可定位原文的条目留待补充。
- **沿时间轴追踪证据。** 年份轴呈现发表顺序，弧线呈现已知引文关系，主题索引串联多篇文献里的相关摘句。点击论文、主题或引用可回查知识条目和原文。
- **自动推进与核验全流程。** 六个阶段显示当前采用成果、交接状态与核验结果。可用本地 BGE 模型辅助筛选，四角色协作生成待复核的意见。归档包保留稿件、数据、图件、脚本、证据与版本记录。
- **运行高铁简支梁算例。** 从首页「列车过桥自动研究」设置跨度、频率、车辆参数和车速，自动求解移动荷载、绘制动力系数曲线并起草报告。也可导入自己的实验或仿真数据。

[0.5.4 使用与复现指南](docs/desktop-v054.md) · [界面快照](docs/ui/) · [Hardanger Bridge 实测与评分](docs/hardanger/) · [本机知识库与命题协作](docs/desktop-v040.md)

## 早期演示 · 高铁列车过桥

<a href="https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/SciFlow-Research.mp4"><img src="docs/bridge-study/SciFlow-Cover.png" width="640" alt="下载 64 秒 SciFlow 研路宣传片，高铁列车驶过简支梁桥"></a>

**[下载宣传片 · 64 秒 MP4](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/SciFlow-Research.mp4) · [阅读科研报告](docs/bridge-study/bridge-report.pdf) · [查看运行结果](docs/bridge-study/) · [下载整套资料](https://github.com/OmnixSI/SciFlow/archive/refs/tags/study-bridge-2026-12-12.zip)**

车速越快，桥梁动力系数就越大吗？这次用 SciFlow 0.5.4-preview.3 跑完了从文献检索到归档的六个阶段。29 条题录生成 26 张可定位的证据卡，23 篇文献进入草稿。通过 [501 个速度点的仿真曲线](docs/bridge-study/speed.png)，可以看到动力系数随速度比有升有降。

[下载桌面复测报告](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/report.html) · [下载文献知识图谱](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/atlas.html) · [研究资料发布页](https://github.com/OmnixSI/SciFlow/releases/tag/study-bridge-2026-12-12)。HTML 文件下载后在浏览器中打开。

## 真实项目

第一次使用也可选择「打开桥梁样例」，在「方法与实验」连接两张方法卡，再点击「自动推进」。该样例使用教学合成 CSV。

1. 新建研究项目，选择 A 有题或 B 无题。填写题面或领域；B 路可检索、发起独立查新并将候选加载为题面。
2. 在「选题与证据」设置检索词与范围。从开放来源读取正文或导入本地 PDF，检查证据卡定位和适用范围。启用自动初筛和推进后，应用会按已核验的输入更新后续阶段。
3. 单一方法可直接登记验证方案。组合多种方法时，在 S5 连线并写明接口和验证条件。导入实验 CSV，标记为实测、仿真或教学来源。简支梁教学求解器可生成独立仿真 CSV。
4. 在分析面板选择绘图列，计算新结果列，或用三分位切点比较高低组和四分位敏感性。图件关联源数据行，分组指标与采用的结果一起交接到稿件。
5. 用已确认的证据与结果版本生成候选稿，记录导师意见和处理。内审会核对引用、单位和锁定的分组结果。研究者写下退回理由或本版通过依据。
6. 从「返修与归档」导出研究包，复核清单、派生列、分组复算和当前研究者判断。研究包有 Markdown、HTML、CSV、PNG、Python 绘图脚本及 JSON 记录。

项目路线可查看多会话分支、摘要继承、候选输出、采用状态和读取回执。绿色实线对应两个当前采用产物之间已有明确输入回执的交接。

## 默认依赖和连接

Windows EXE 与 macOS App 都自带 Electron。基础流程、绘图和研究包导出可离线使用。独立复跑导出的 Python 脚本需要本机 Python 与 Matplotlib。

- **ChatGPT** 在本机终端安装官方 Codex CLI 并运行 `codex login`。回到「模型连接」检测登录、测试连接，再设为当前项目。Mac 从 Finder 启动时也会查找本机用户目录和 Homebrew 的 CLI。项目启用后，Codex 收到选中的阶段输入及证据摘录。 [Codex 登录](https://learn.chatgpt.com/docs/auth) · [Codex 非交互模式](https://learn.chatgpt.com/docs/non-interactive-mode)
- **Claude Code** 在 Anthropic 官方客户端使用自己的 Claude 账号登录。打开任一阶段的「Claude Code 交接」，准备并复制任务，在本机 Claude Code 运行，再把返回的 JSON 回填。回填结果与任务创建时的资料版本绑定，进入原阶段的 Agent 会话。 [Claude Code CLI](https://code.claude.com/docs/en/cli-reference) · [订阅与凭证条款](https://code.claude.com/docs/en/legal-and-compliance)
- **DeepSeek** 可使用本机环境变量 `DEEPSEEK_API_KEY`，或由软件用系统密钥保护保存 Key。测试只发送空白样例。 [DeepSeek API](https://api-docs.deepseek.com/)
- **模块库** 保留两轮调研的 262 个仓库案例。预装技能附带上游 SKILL.md、MIT 许可、锁定提交和文件哈希。模型会话读取当前阶段的指令节选。可加载本机 SKILL.md 并替换阶段默认项。[K-Dense](https://github.com/K-Dense-AI/scientific-agent-skills) · [新增学术技能](docs/academic-skills.md)
- **会话编排** 参考 OpenMausBot 提交 `68e42e6e6138fa13affaf955be5907c447b95e39` 的任务派发、交接状态和线程上下文分割。SciFlow 将输入快照、运行状态和下游读取回执绑定到研究成果。 [任务派发源码](https://github.com/milind-soni/OpenMausBot/blob/68e42e6e6138fa13affaf955be5907c447b95e39/server/board/dispatcher.ts) [交接状态源码](https://github.com/milind-soni/OpenMausBot/blob/68e42e6e6138fa13affaf955be5907c447b95e39/packages/phone-protocol/src/handoff-status.ts)

## 同一源码构建两平台

`package.json` 是两个平台的根配置。在 Windows 或 Mac 上使用 Node.js 24：

```sh
npm ci
npm run verify
npm run dist
```

`npm run dist` 在 Windows 生成 x64 便携 EXE，在 Mac 生成 Apple Silicon 的 DMG 和 ZIP。也可显式运行 `npm run dist:win` 或 `npm run dist:mac`。产物在 `dist`。双平台工作流从同一提交构建和测试两个目标。科研数据和登录配置留在系统应用数据目录。通过 `SCIFLOW_WORKSPACE_DIR` 可指定独立测试工作区。 [双平台构建工作流](.github/workflows/desktop.yml)

Windows 上也能交叉封装带临时签名的 macOS Apple Silicon 试用 ZIP。使用官方 Electron ARM64 运行时、同次 Windows 构建的 `app.asar` 和 rcodesign。

```text
python tools/pack-mac-preview.py --runtime electron-v45.6.1-darwin-arm64.zip --asar dist/win-unpacked/resources/app.asar --signer rcodesign.exe --output dist
```

脚本检查运行时 SHA-256、Mach-O 架构、资源签名和框架链接。正式 Mac 构建及原生启动检查走 macOS 主机或项目工作流。 [Electron 运行时](https://github.com/electron/electron/releases/tag/v45.6.1) · [临时签名工具](https://github.com/indygreg/apple-platform-rs/releases/tag/apple-codesign/0.29.0)

源码许可证以项目设置为准，随附的 Skill 使用各自上游许可。HarmonyOS Sans SC Black 字体版权 © 2021 Huawei Device Co., Ltd. [随应用附带的字体许可](ui/fonts/HarmonyOS-LICENSE.txt)
