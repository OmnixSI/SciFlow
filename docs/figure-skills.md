# 绘图工具的选择、交接与复核

2026 年 12 月 12 日核对了四个上游仓库的技能入口、许可证、运行要求和示例。选择工具时先确定读者要从图里得到什么，以及作者下一轮需要编辑什么。下面的路径指当前云环境的用户目录。换一台电脑时可从文末的固定提交取得对应版本。

| 交付目标 | 工具和入口 | 所需环境 | 交付物与检查 |
| --- | --- | --- | --- |
| 可复算的趋势、对比柱图、热图或多面板图 | Figures for Papers，`scientific-figure-making` | Python 和 Matplotlib | CSV、绘图源码、含文本的 SVG、白底 PNG。复核采样数、单位、图例和印刷尺寸 |
| 同事要在 Origin 里修改曲线、数据或图例 | EditaPlot，`editaplot` | 实体 Windows 10/11 x64、64 位 CPython 3.11 或 3.12、Origin/OriginPro 2021 及以上 | OPJU、预览图、列方案和校验结果。重开项目并回读曲线与坐标轴 |
| 把参考图重建为可拖动的模型组件 | Codex Visio 论文绘图，`visio-image-rebuilder` | Windows、PowerShell 和桌面 Visio 的 COM 接口 | VSDX 和 SVG 预览。修改标签、移动组件，检查连接关系和箭头方向 |
| 个人非商业的成套图表与方法示意 | `vivid-illustration-skill` | Python 3.10+，完整资源包。部分任务需要浏览器或其他专用软件 | 数据图保留源码，架构图保留 SVG 和可编辑 PPTX。按图号核对图集、输入和输出 |

## 用高铁简支梁案例检查图意

1. **主图回答车速与动力系数的关系。** 读取 [bridge.csv](bridge-study/bridge.csv) 的 501 行。横轴为 `speed_kmh`（km/h），纵轴为无量纲的 `DAF`。逐行核验 `dynamic_mm / static_mm` 与 `DAF` 之差在输入精度内。曲线保留全部采样点。标明 72–432 km/h 网格内最大值 2.55137 及对应的 361.44 km/h。正文把推论限定在这组仿真工况。
2. **分组图回答改变哪项输入会移动峰值。** [peaks.csv](bridge-study/peaks.csv) 每行代表一个工况。以 `case` 分组，分别绘制峰值车速和动力系数。全网格与 150–350 km/h 子区间的峰值分栏列出，子区间基准值为 349.92 km/h、2.40618。确定性扫描的数据点不构成重复试验，误差条需要另有统计依据。
3. **机制图说明物理对象和计算顺序。** 将列车、车轴、桥跨、跨中测点、静挠度分支、动挠度分支和峰值之比列为对象。标出跨度、轴距和运动方向，逐一核对公式与图中符号。按对象验收 VSDX 或原生 PPTX 形状，检查截图底图已清除、标签仍可编辑、拖动后连线正确。
4. **稿件与汇报共用同一版本。** 每幅图记录源文件、列、单位、筛选范围、计算规则与图号。图题排在图下，表题排在表上，采用黑色文字，避免仅靠颜色区分曲线。对比柱图用零基线。放进 Word 后按最终版宽检查刻度和标注，作者审完 Word 再进行 PDF 转换。

## 实际安装和验证范围

- **Figures for Papers** 的个人入口在 `~/.agents/skills/scientific-figure-making/SKILL.md`，示例脚本保留在 `~/.local/share/sciflow-figure-sources/figures4papers/`。工具提供风格参考、示例和接口说明，具体代码按数据列编写。云端用上述基准数据逐行核对挠度比，按其排版建议绘制并解码了 2100 × 1200 像素、300 dpi 的 PNG，同时检查了 SVG 中可编辑的文本元素。会刊最终尺寸依投稿指南确定。
- **EditaPlot** 的个人入口在 `~/.agents/skills/editaplot/SKILL.md`，完整 Windows 源码保存在 `~/.local/share/sciflow-figure-sources/editaplot/`。在符合条件的电脑上保留整个目录，从仓库根依次运行 `.\editaplot.cmd setup` 和 `.\editaplot.cmd doctor`。先让作者确认每列用于绘制、标注、计算核验还是留存，对含义不明的列逐一澄清。固定方案后通过 `origin-smoke`、`render`、`verify` 检查。当前 Linux 环境完成了源码核验，Origin 连接和 OPJU 回读待在实体机执行。
- **Visio** 的个人入口在 `~/.agents/skills/visio-image-rebuilder/SKILL.md`，附 PowerShell 重建脚手架、导出和检查脚本。此处核对了完整目录。Windows 端需用 Visio 重开成品验收原生对象。上游默认 PPTX 导出会插入 Visio 的整页 SVG，逐个组件的编辑性要在 VSDX 内检查。
- **Vivid** 的个人入口在 `~/.agents/skills/vivid-illustration-skill/SKILL.md`，保留完整资源目录。数据图和架构图分别由 `channels/vivid-figure-skill` 与 `channels/vivid-architecture-diagram-skill` 处理。独立解释器位于技能目录的 `.venv/bin/python`。已验证 74 个依赖包兼容，在该解释器完成基准曲线 PNG 读回和原生 PPTX 形状文本读回。上游模板逐项验收、浏览器渲染和 Office 实机验收另行进行。

## 固定版本与许可

| 固定提交与授权 | 入口相对路径 | 入口 SHA-256 |
| --- | --- | --- |
| [ChenLiu-1996/figures4papers · CC BY-NC 4.0](https://github.com/ChenLiu-1996/figures4papers/tree/daa2833f03878454cb9b6ad3f9ecb68acad36ade) | `scientific-figure-making/SKILL.md` | `952300b4d0bd8fbd0c55aaa732a47a0abb8e9707bc80965c8e70221ef13f0292` |
| [hang-jin/editaplot · Apache-2.0](https://github.com/hang-jin/editaplot/tree/d93cd319c789d078da55acd75d120209b9288c83) | `skill/editaplot/SKILL.md` | `89c524b92a427d7d441aa2a60da62e0d0bcefff509a8a58e3cb56e2cf294a5e7` |
| [pengjunchi0/codex-visio-paper-figure-skill · MIT](https://github.com/pengjunchi0/codex-visio-paper-figure-skill/tree/bd6e7d22c2494b17cd13c8e1b17afb3567e4a7f6) | `SKILL.md` | `128cc8ff2100c3b321e4952a883fcba5548ef0e859f66e599d4d3442b67bae23` |
| [yjz211/vivid-illustration-skill · 个人非商业许可](https://github.com/yjz211/vivid-illustration-skill/tree/b9d5c1e4f798cbacf77d62b1f48d9e50c8512ab8) | `SKILL.md` | `126d4400c7b4de351329284576539f4cf0c51f6b39f8c8ac0010c8cef881779f` |

四套工具分别保存在用户目录。Figures for Papers 的受许可内容要求署名和非商业使用。Vivid 的二次开发、改编、托管、打包分发和商业使用均需要作者事先书面许可。将软件交付给其他用户时，保留相应来源和使用条件，个人技能由使用者按许可独立取得。
