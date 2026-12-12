# SciFlow · 研路

SciFlow 是本地科研工作台，Windows 和 macOS 共用一份源码、数据模型与界面。Windows x64 双击便携 EXE。macOS 13 及以上的 Apple Silicon 设备可解压 ARM64 试用包得到 SciFlow.app。从 v0.2.0 起，macOS Intel 停止维护。 [下载](https://github.com/OmnixSI/SciFlow/releases)

新版界面使用 Material UI 和 HarmonyOS Sans SC Black。 [界面快照](docs/ui/) · [Hardanger Bridge 实测与评分](docs/hardanger/) · [早期 Windows 算例](docs/windows-benchmark.md)

第一次使用选择「打开桥梁样例」，进入「方法与实验」连接两张方法卡，然后点击「自动推进」。软件会保留每阶段候选、实际交接输入与采用路径。样例 CSV 为教学合成。

## 研究演示 · 高铁列车过桥

<a href="https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/SciFlow-Research.mp4"><img src="docs/bridge-study/SciFlow-Cover.png" width="640" alt="下载 64 秒 SciFlow 研路宣传片，高铁列车驶过简支梁桥"></a>

**[下载宣传片 · 64 秒 MP4](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/SciFlow-Research.mp4) · [阅读科研报告](docs/bridge-study/bridge-report.pdf) · [查看运行结果](docs/bridge-study/) · [下载整套资料](https://github.com/OmnixSI/SciFlow/archive/refs/tags/study-bridge-2026-12-12.zip)**

车速越快，桥梁动力系数就越大吗？这次用 SciFlow 0.5.4-preview.3 跑完了从文献检索到归档的六个阶段。29 条题录生成 26 张可定位的证据卡，23 篇文献进入草稿。通过 [501 个速度点的仿真曲线](docs/bridge-study/speed.png)，可以看到动力系数随速度比有升有降。

[下载桌面复测报告](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/report.html) · [下载文献知识图谱](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/atlas.html) · [研究资料发布页](https://github.com/OmnixSI/SciFlow/releases/tag/study-bridge-2026-12-12)。HTML 文件下载后在浏览器中打开。

## 真实项目

1. 新建研究项目，选择 A 有题或 B 无题。填写题面或领域；B 路可检索、发起独立查新并将候选加载为题面。
2. 为 Crossref 设置检索词、年份、轮数和可选的题名聚焦。核过的原文可登记为带定位的证据卡。新项目默认要求写下纳入依据和适用范围，确认即可继续自动推进。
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
- **模块库** 含两轮调研 262 个仓库，六个默认模块来自科研职责匹配的最高 Star Skill 库。上游 SKILL.md、MIT 许可、锁定提交和文件哈希随产品附送。模型会话读取当前阶段的指令。可加载本机 SKILL.md 并替换阶段默认项。 [K-Dense](https://github.com/K-Dense-AI/scientific-agent-skills)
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
