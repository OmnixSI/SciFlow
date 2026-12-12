# 0.7.0 工作流与交互设计

[使用手册](desktop-v070.md)　·　[本版验证](releases/0.7.0/)　·　[返回首页](../README.md)

## 从一条判断回到原件

研究主线由人掌握。专家承担边界清楚的核对任务，收到的材料、返回的内容和最终采用的判断各自留有版本。讨论和采纳分开后，可以保存不同意见，也可以在写作时回到当初的依据。

```mermaid
flowchart LR
  M["主会话<br/>问题和本轮目标"] --> P["研究者预览<br/>材料、范围与上限"]
  P --> A["原文核对"]
  P --> B["反证审查"]
  A --> D["并排比较"]
  B --> D
  D --> H["本人决定<br/>只回写选定内容"]
  H --> M
  D --> K["保留夹<br/>原句、前后文、定位"]
  K --> T["回到原件"]
  T --> V{"原件版本有效？"}
  V -->|是| C["核对与采用"]
  V -->|否| R["重定位并保留旧记录"]
  R --> T
  C --> W["关联具体稿段"]
  W --> I["原文或数据变化<br/>列出受影响的稿段"]
```

### 边界与实现

| 情形 | 软件动作 | 核对入口 |
| --- | --- | --- |
| 给专家派任务 | 在主进程核对项目、阶段、会话与材料快照。每次派发有停止条件，至多两路并发。转交只携带指定内容 | [专家分支](../src/discussion.mjs) · [回答与原句](../src/expert-reply.mjs) |
| 给一句话做高亮 | 保存准确选区、前后文和来源版本。重复出现的原句需要位置。撤回前查看关联，重新定位后重新决定 | [原件与定位](../src/sources.mjs) · [保留与撤回](../src/clips.mjs) |
| 调整创新点 | 先订范围，再查近邻、引文和反例。按实际命中和核读记录计算覆盖。可行性意见不会自动选题 | [查新与比较](../src/innovation.mjs) · [索引和去重](../src/literature-index.mjs) |
| 让 AI 参与试算 | 研究者指定表格、公式和容差。程序本地计算，仅在单独授权后附上当前表。评语中的数值单独展开核对 | [试算](../src/pilot.mjs) · [数值与评语分离](../src/pilot-report.mjs) |
| 更新数据或文献 | 检查依赖、下游交接和过期引用。旧稿保留原有记录，新版本要按当前来源核验 | [变更影响](../src/revisions.mjs) · [验收与回执](../src/workflow.mjs) |
| 离开主窗口 | 独立进度岛只接收白名单状态及计数。锁定或进入隐私模式后收起内容。位置按当前显示器重新约束 | [状态投影](../src/progress.mjs) · [置顶小窗](../src/desktop-island.mjs) |
| 需要外部协作 | 经配对后的任务板派单。本机只为受限的一项任务开放可审阅草案，采用由任务所有者决定 | [看板与 MCP](web-board.md) |

### 从 0.6.0 到 0.7.0

| 工作 | 0.6.0 已有 | 0.7.0 补充 |
| --- | --- | --- |
| 提问 | 阶段会话、附件与可展开回执 | 七种专家职责、点名、分支、并排对照、追问和本人决定 |
| 创新点 | 选题、开放题录和本机证据库 | 分轮查新、对照矩阵、资源条件、可推翻假设和参数试算 |
| 写作 | 技能组合、报告、幻灯片和引用 | 永久保留的选区、稿段关联、版本变化和撤回影响 |
| 研究管理 | 六阶段、采用与归档 | 路线、成果预览、图点返查、验证方案冻结和本人学习记录 |
| 桌面操作 | 暖纸点阵、主题色与模型设置 | 折叠侧栏、置顶进度岛、透明材质适配和独立动效开关 |
| 交付 | 便携 EXE 与压缩包 | 当前用户安装器、Apple Silicon 磁盘映像、统一读书鸽图标和版本命名 |

## 对照过的产品设计

下表依据公开说明、示例或源代码，链接固定到本次核对的提交。比较范围限于具体工作步骤，不代表对这些产品做过完整性能测试。0.7.0 的实现取舍可以用上面的代码和本版验收记录复核。

| 产品或框架 | 可借鉴的处理 | SciFlow 中的取舍 | 依据 |
| --- | --- | --- | --- |
| Elicit | 系统综述示例把多条检索、摘要筛选、字段提取和报告拆开。公开评测区分接口故障和成功返回零结果。 | 把查新检索与生成式讨论分开，区分未命中、服务失败和额度用尽。 | [1](https://github.com/elicit/api-examples/blob/7579644c5b4a77d9694a6fa101be6d7c5a9508d1/python/5_systematic_review.py#L15) · [2](https://github.com/elicit/elicit-paper-search-eval/blob/010b6abc530d9e37d9e1fc3bd115f841395dc494/README.md#L261) |
| ASReview LAB | 研究者标记相关性，模型更新候选排序，单独显示筛选进度和停止依据。 | 保留本人筛选理由。机器初筛后，引用仍需可定位的正文。 | [1](https://github.com/asreview/asreview/blob/c1d7dee08da4b083c713340127e571fded2046b1/docs/source/lab/screening.rst#L9) · [2](https://github.com/asreview/asreview/blob/c1d7dee08da4b083c713340127e571fded2046b1/docs/source/lab/progress.rst#L4) |
| Local Citation Network 与 OpenAlex | 围绕种子论文找前后向引文。OpenAlex 区分参考关系、相关论文与撤稿状态。 | 对照上游参考和下游引用，记录撤稿状态以及缺少引文种子的情况。 | [1](https://github.com/LocalCitationNetwork/LocalCitationNetwork.github.io/blob/6a21efc4b946b3ec098bb29e7d039731848e93a6/README.md#L5) · [2](https://github.com/ourresearch/openalex-docs/blob/8cec9dba1ee17af56e5de4666f63650a02fb798b/api-entities/works/work-object/README.md#L654) · [3](https://github.com/ourresearch/openalex-docs/blob/8cec9dba1ee17af56e5de4666f63650a02fb798b/api-entities/works/work-object/README.md#L439) |
| scite 与 PaperQA | scite 示范区分支持、对比和提及，PaperQA 把证据收集与回答分开。 | 支持、反例和待核分开保留。一条题录不能单独证明观点。 | [1](https://github.com/scitedotai/scite-ai-skills/blob/11a1fce7c43e8d21151ceffe0d11b555fba05398/skills/scite-grounded-research/SKILL.md#L32) · [2](https://github.com/Future-House/paper-qa/blob/c692d0dfeac4a0296599f7fe21a253a58b7ac12a/README.md#L233) |
| Zotero | 注释保存页码、位置、颜色、作者和评论，侧栏按标注属性筛选。 | 从选区保留原文、定位及版本。原件更新后需重新核对。 | [1](https://github.com/zotero/zotero/blob/f56e46912285668750ae1d8b0dc7a129a1aa19e1/chrome/content/zotero/xpcom/annotations.js#L56) · [2](https://github.com/zotero/reader/blob/3c40b932f7cdce17702a5c0927452b3ea6efa2dd/src/common/components/sidebar/annotations-view.js#L11) |
| Obsidian | 可直接链接某段内容，反向链接区分显式关联和未链接提及。 | 显式关联具体稿段，撤回采用前先列出受影响的文字。 | [1](https://github.com/obsidianmd/obsidian-help/blob/dfcde45808a911f65e64de4337eb9d479a8d51bc/en/Linking%20notes%20and%20files/Internal%20links.md#L96) · [2](https://github.com/obsidianmd/obsidian-help/blob/dfcde45808a911f65e64de4337eb9d479a8d51bc/en/Plugins/Backlinks.md#L26) |
| VS Code 与 OpenAI Agents SDK | VS Code 区分独立执行的子代理和可继续交互的子会话。SDK 区分主控调用专家与转交对话。 | 保留主会话，专家独立作答。指定追问、转交或把分支改成查新方向。 | [1](https://github.com/microsoft/vscode-docs/blob/4a7b499a600f8cce47dc8703749005c84cf3d8f6/docs/agents/run/subagents.md#L33) · [2](https://github.com/openai/openai-agents-python/blob/f6a4ffba148ffb5383be51f3e37232db67352e0c/docs/multi_agent.md#L26) · [3](https://github.com/openai/openai-agents-python/blob/f6a4ffba148ffb5383be51f3e37232db67352e0c/docs/human_in_the_loop.md#L3) |
| Open WebUI | 多模型回答可以切换、选择与合并，菜单使用位移与缩放过渡。 | 并排显示判断和反例，由本人写回主会话，不按票数删除分歧。 | [1](https://github.com/open-webui/open-webui/blob/f8e9e6cef585b4bb83029d717ac4bef47ddb2a28/src/lib/components/chat/Messages/MultiResponseMessages.svelte#L219) · [2](https://github.com/open-webui/open-webui/blob/f8e9e6cef585b4bb83029d717ac4bef47ddb2a28/src/lib/components/common/Dropdown.svelte#L460) |
| ComfyUI | 区分整次执行与当前节点进度，队列浮层使用短过渡。 | 主界面保留阶段进度，独立小窗可切换任务、待确认和用量。 | [1](https://github.com/Comfy-Org/ComfyUI_frontend/blob/74ad56f8c948fc7dadf20a34b4661d231b7f5ae1/src/platform/execution/composables/useQueueProgress.ts#L16) · [2](https://github.com/Comfy-Org/ComfyUI_frontend/blob/74ad56f8c948fc7dadf20a34b4661d231b7f5ae1/src/platform/queue/components/QueueProgressOverlay.vue#L5) |
| n8n 与 Dify | n8n 标记受上游改动影响的已有结果，支持工具人工确认。Dify 为人工输入配置表单与送达方式。 | 输入变化后标记受影响的下游版本。外部模型和跨任务交接单独预览。 | [1](https://github.com/n8n-io/n8n-docs/blob/084ebe807ab30fbac2599565aa6ac54648249086/docs/build/understand-workflows/understand-executions/understand-dirty-nodes.md#L17) · [2](https://github.com/n8n-io/n8n-docs/blob/084ebe807ab30fbac2599565aa6ac54648249086/docs/build/integrate-ai/ai-examples/human-in-the-loop-for-tools.md#L16) · [3](https://github.com/langgenius/dify/blob/477d11a65aff1c2672af00453aac1c836bc72b81/web/app/components/workflow/nodes/human-input/panel.tsx#L28) |
| JupyterLab 与 Quarto | 计算单元可折叠和查看结果，论文可链接到产生图表的计算文档，并发布多种格式。 | 图件回跳输入行，报告与数据脚本一并交付，保留可离线复算的算例。 | [1](https://github.com/jupyterlab/jupyterlab/blob/4dadf0666c0e56042a2447050f76c224809d876c/docs/source/user/notebook.md#L125) · [2](https://github.com/quarto-dev/quarto-web/blob/b87b5eeecbb18a859d0248f922b43609344556e2/docs/manuscripts/index.qmd#L27) |
| OpenReview | 作者端按稿件汇总直接回复和评审记录。 | 反馈和决定跟随稿件版本，内审与最终提交分开。 | [1](https://github.com/openreview/openreview-web/blob/1ec89e19141097d9a372d45884ea9fbbf0fa0768/components/webfield/AuthorConsole.js#L42) |
| Material Web 与 Fluent UI | Material 提供时长与缓动分级，Fluent 抽屉按尺寸和方向定义进入退出动画。 | 折叠与抽屉区分方向和交互层级，尊重减少动态效果设置。 | [1](https://github.com/material-components/material-web/blob/cb209f390b93fbcdcf00935d061255b6796ad1a7/tokens/versions/v0_192/_md-sys-motion.scss#L25) · [2](https://github.com/microsoft/fluentui/blob/e94c027c56db4f2b5596fdcec57a2f7486c27ef0/packages/react-components/react-drawer/library/src/shared/drawerMotions.ts#L14) |
| Electron 与 AppKit | Electron 支持独立置顶窗口、macOS vibrancy 和 Windows 背景材质。AppKit 的 NSGlassEffectView 从 macOS 26 提供。 | 操作层按平台选择原生材质，证据与阅读区域保持实底。 | [1](https://github.com/electron/electron/blob/5be310e6f2e0fe786f6496fb7cfbf113f99c8139/docs/api/base-window.md#L952) · [2](https://github.com/electron/electron/blob/5be310e6f2e0fe786f6496fb7cfbf113f99c8139/docs/api/base-window.md#L1536) · [3](https://github.com/electron/electron/blob/5be310e6f2e0fe786f6496fb7cfbf113f99c8139/docs/api/base-window.md#L1544) · [4](https://github.com/dotnet/macios/blob/97d7f83167b8b4f285e51da40a18307764e46934/src/appkit.cs#L35516) |
