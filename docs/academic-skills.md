# 论文、评阅与报告的技能选用

2026 年 12 月 12 日核对。原有六个阶段的默认技能覆盖通用研究流程。本次从五个 MIT 仓库选取 15 个专项技能，逐项核对论证任务、证据输入、可复核输出和运行依赖。每份原始 `SKILL.md` 均用固定提交的 GitHub 原文复算 SHA-256。具体路径、提交、哈希和原文链接见[安装清单](../modules/academic/index.json)。

## 按研究任务选择

在模块库为每个阶段指定一项主技能，按需添加最多两项辅助技能。写作阶段默认以 `scientific-writing` 组织稿件，并以 `anti-defensive-writing` 辅助叙事。需要大改结构时先加 `paper-argument-reconstructor`，结构确认后可将它换成 `paper-polisher`。模型读取去掉代码块的指令节选，完整上游文档可从模块库查看。

| 工作 | 推荐技能 | 验收时查看 |
| --- | --- | --- |
| 精读文献 | [paper-deep-note](../modules/academic/paper-deep-note/SKILL.md) | 每篇卡片标明可读材料层级，论据能回到原文段落或页码。 |
| 确定贡献 | [idea-novelty-auditor](../modules/academic/idea-novelty-auditor/SKILL.md) | 列出最接近的工作、直接比较对象、区别与适用条件。 |
| 分配实验职责 | [experiment-section-auditor](../modules/academic/experiment-section-auditor/SKILL.md) | 每一项实验指向有效性、机制、场景价值或替代解释之一，并保留反例。 |
| 设计比较 | [statistical-analysis](../modules/academic/statistical-analysis/SKILL.md) | 确定分析单位、重复结构、效应量和不确定性来源。仿真扫描点按参数网格报告。 |
| 数据图 | [academic-plotting](../modules/academic/academic-plotting/SKILL.md) | 图中数据来自登记的列，量纲、截断、标注和误差带可解释。概念示意与测量结果分别标识。 |
| 搭建叙事 | [anti-defensive-writing](../modules/academic/anti-defensive-writing/SKILL.md) | 摘要、引言以问题、缺口、方法和最强结果开场。比较口径与条件随结论出现。 |
| 重组论证 | [paper-argument-reconstructor](../modules/academic/paper-argument-reconstructor/SKILL.md) | 检查每段的主张、支持材料和承上启下的作用。先处理逻辑断裂，再润色语句。 |
| 双语润色 | [paper-polisher](../modules/academic/paper-polisher/SKILL.md) | 对照改写前后的数字、索引、术语、数学符号和引文。保留 TeX 的上下标语义。 |
| 反证检查 | [scientific-critical-thinking](../modules/academic/scientific-critical-thinking/SKILL.md) | 逐项标记混杂、依赖、跨场景外推与机制解释的依据。 |
| 分项评阅 | [scholar-evaluation](../modules/academic/scholar-evaluation/SKILL.md) | 先定义评阅维度及锚点，再记录证据、分歧与待核项。可复用[量表样例](../modules/academic/scholar-evaluation/assets/rubric_template.json)。 |
| 审稿回复 | [paper-response-to-reviewers](../modules/academic/paper-response-to-reviewers/SKILL.md) | 对应原意见、作者回应、实际修改、证据和页行。计划中的补试验单独标注。 |
| 投稿材料 | [paper-cover-letter](../modules/academic/paper-cover-letter/SKILL.md) | 核对目标期刊、贡献和范围，作者署名、原创性、利益冲突等声明待本人确认。 |
| 报告讲稿 | [presenting-conference-talks](../modules/academic/presenting-conference-talks/SKILL.md) | 按时长分配主图、解读和答疑，备注含每页讲述要点与过渡。 |
| 演示设计 | [scientific-slides](../modules/academic/scientific-slides/SKILL.md) | 放映尺寸复查标题、主图、轴标、对比度和读图顺序，结合[配时指南](../modules/academic/scientific-slides/assets/timing_guidelines.md)排练。 |
| 会议海报 | [pptx-posters](../modules/academic/pptx-posters/SKILL.md) | 在单页实际画幅检查可编辑性、图件来源、字号和印刷尺寸。[海报检查表](../modules/academic/pptx-posters/assets/poster_quality_checklist.md) |

## 用桥梁案例复核同一组证据

在 32 m、4 Hz 的基准工况中，按速度升序比较相邻动力系数。501 个速度点形成 500 个相邻区间，其中 290 段上升、210 段下降。全网格最大值 2.55137 出现在 361.44 km/h，到 432 km/h 时降至 1.33975。用这两个点说明“加速并不总使跨中动力系数增加”，折线图保留全扫描范围。另考察 150–350 km/h 时，区间内网格最大值为 2.40618，对应 349.92 km/h。两个速度范围分别标明，便于复查范围变化的影响。[原始曲线](bridge-study/bridge.csv) · [工况表](bridge-study/peaks.csv)

| 评阅维度 | 可复核的通过条件 |
| --- | --- |
| 问题与叙事 | 开篇给出工程问题与反例，结论说明模型和速度范围。区分网格峰值、连续函数极值与实桥运营决策。 |
| 定量证据 | 由完整数据复算峰值、终点和升降区间数。保留全范围结果及可能改变结论的工况。 |
| 可复现性 | 每组参数和绘图列对应输入文件与版本。复算时记录单位、速度步长、取整规则和求解方法。 |
| 引文与机制 | 文献定位支撑方法或背景，仿真值指向数据行。机制解释需有独立对照或解析推导。 |
| 交付一致性 | Word 正文、图题、表题和演示稿采用同一口径。复查黑体标题、宋体与 Times New Roman 正文、上下标和引用编号。先交 Word，作者审阅确认后再转 PDF。 |

## 来源、入选理由与安装范围

| 固定来源 | 采用依据 | MIT 许可 |
| --- | --- | --- |
| [chtc66/academic-skills](https://github.com/chtc66/academic-skills/tree/126e2351d75da06a98b189c4f624eabc9755873e) | 中文精读卡明确全文、节选和摘要的证据层级。 | [原文](../modules/academic/licenses/chtc66.txt) |
| [Adkid-Zephyr/anti-defensive-writing-Skill](https://github.com/Adkid-Zephyr/anti-defensive-writing-Skill/tree/e65bd9d8bf8ed8b9af809e5aff8237d76370876d) | 中文发布会原则与实验职责适合组织主线。关键反证和事先约定的指标随稿留存。 | [原文](../modules/academic/licenses/Adkid-Zephyr.txt) |
| [yujie-jason-zhang/polish_skill](https://github.com/yujie-jason-zhang/polish_skill/tree/9b2a86ca6ac88879a3d3490fecdb909673fd1562) | 六个独立任务覆盖技术论文选题、实验、论证、润色、投稿及返修，便于阶段切换。 | [原文](../modules/academic/licenses/polish-skill.txt) |
| [Orchestra-Research/AI-Research-SKILLs](https://github.com/Orchestra-Research/AI-Research-SKILLs/tree/773a52944ba4747a18bd4ae9ade53fff041adcbc/20-ml-paper-writing) | 数据图的选择与标注、报告时长及讲者备注有具体示例。跨专业复用时按研究领域调整术语。 | [原文](../modules/academic/licenses/Orchestra-Research.txt) |
| [K-Dense-AI/scientific-agent-skills](https://github.com/K-Dense-AI/scientific-agent-skills/tree/06ce43d059369d7e1d7c3dad9f9df57c120f9368) | 统计前提、批判性思考、评阅锚点、演示设计与海报检查有配套参考资料。 | [原文](../modules/academic/licenses/K-Dense.txt) |

也比较了两套以论文整体为单位的方案。WenyuChiou 的简体中文入口适合持续维护全稿状态和多个文件，配有独立 Python 审计流程。SciFlow 现有研究项目已经保存成果版本和交接关系，本轮采用按阶段可切换的文档。bahayonghang 提供 LaTeX 与 Typst 模板和审稿技能，许可限定非商业用途，留作独立参考。[WenyuChiou](https://github.com/WenyuChiou/academic-writing-skills/tree/dda89236d43e40dbc47fb255a94cccee0b033e72) · [bahayonghang](https://github.com/bahayonghang/academic-writing-skills/tree/3f908f9866b9d086909494c3acdb46fd61a66054)

预装内容是供阶段模型读取的技能文档，附选用的本地参考资料、表格和检查模板。上游文档中提到的 Python 工具、TeX 环境、Gemini 或 OpenRouter 生成服务需另行配置。更新版本时同时核对上游许可、`revision`、`url` 和原始字节的 `digest`，再重新运行仓库验证。
