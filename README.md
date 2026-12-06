# SciFlow · 研路

SciFlow 是本地科研工作台，Windows 和 macOS 共用一份源码、数据模型与界面。Windows x64 双击便携版 EXE。macOS 选择适合芯片的 App 或 DMG，Apple 芯片使用 `arm64`，Intel 芯片使用 `x64`。0.1.0 的 Mac 构建用于试用，正式分发需 Developer ID 与 Apple 公证。

第一次使用选择「打开桥梁样例」，进入「方法与实验」连接两张方法卡，然后点击「自动推进」。软件会保留每阶段候选、实际交接输入与采用路径。样例 CSV 为教学合成。

## 真实项目

1. 新建研究项目，选择 A 有题或 B 无题。填写题面或领域；B 路可检索、发起独立查新并将候选加载为题面。
2. 为 Crossref 设置检索词、年份和轮数。文献元数据可筛选，核过原文的内容录为带页位的证据卡，可附本地原件。
3. 在 S5 连接方法卡并记录如何验证。导入实验 CSV，选择实测、仿真或教学来源。简支梁教学求解器可以生成一份独立仿真 CSV。
4. 自动推进会在真正缺少资料时指出缺项。分析面板可选列、图型、单位，查看点对应的原始数据行及 Python 绘图源码。
5. 用证据和运行版本生成候选稿。可修改正文与引用 ID、登记导师意见、记录回复和返修。上游变化会撤掉受影响的下游采用状态。
6. 从「返修与归档」导出后可复核清单。研究包包括 Markdown、HTML、原始 CSV、图件 PNG、可复绘的 Python、附件与 JSON 记录。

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

`npm run dist` 在 Windows 生成便携 EXE，在 Mac 生成 Apple Silicon 与 Intel 两种 App 的 DMG 和 ZIP。也可显式运行 `npm run dist:win` 或在 Mac 上运行 `npm run dist:mac -- --arm64`。产物在 `dist`。项目的 [双平台构建工作流](.github/workflows/desktop.yml) 从同一提交并行构建和启动验证三种架构组合。科研数据和登录配置留在本机系统应用数据目录。通过 `SCIFLOW_WORKSPACE_DIR` 可指定独立测试工作区。

Windows 上也能交叉封装带临时签名的 macOS 试用 ZIP。用对应架构的官方 Electron 运行时、同次 Windows 构建的 `app.asar` 和 rcodesign 运行：

```text
python tools/pack-mac-preview.py --runtime electron-v45.6.1-darwin-arm64.zip --asar dist/win-unpacked/resources/app.asar --signer rcodesign.exe --output dist
```

脚本检查运行时 SHA-256、Mach-O 架构、资源签名和框架链接。正式 Mac 构建及原生启动检查走 macOS 主机或项目工作流。 [Electron 运行时](https://github.com/electron/electron/releases/tag/v45.6.1) · [临时签名工具](https://github.com/indygreg/apple-platform-rs/releases/tag/apple-codesign/0.29.0)

源码许可证以项目设置为准，随附的 Skill 使用各自上游许可。
