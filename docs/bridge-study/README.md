# 高铁简支梁研究与桌面复测

记录于 2026 年 12 月 12 日。本案例使用 SciFlow 0.5.4-preview.3，从论文原句出发，经方法设计、数值分析、写作、内审，最后导出研究材料。

[下载演示视频](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/SciFlow-Research.mp4) · [阅读四页研究报告](bridge-report.pdf) · [下载全部资料 ZIP](https://github.com/OmnixSI/SciFlow/archive/refs/tags/study-bridge-2026-12-12.zip) · [研究资料发布页](https://github.com/OmnixSI/SciFlow/releases/tag/study-bridge-2026-12-12)

## 车速越快，动力系数越大吗？

在这组工况下，动力系数随速度比有升有降。基准模型采用跨度 32 m、一阶频率 4 Hz 的简支梁。8 辆编组的列车以恒定速度通过，车长 25 m，转向架中心距 17.5 m，轴距 2.5 m，每轴 170 kN，阻尼比 2%。

![基准工况下速度比与动力系数的关系](speed.png)

动力系数取跨中动挠度绝对峰值与同列车静挠度峰值之比。在 72–432 km/h 的 [501 个采样点](bridge.csv) 中，**361.44 km/h** 对应网格最大值 **2.55137**，速度比为 1.004。该点的跨中动挠度峰值为 7.98664 mm，静挠度峰值为 3.13034 mm。该模型没有考虑车桥耦合或轨道不平顺，不能直接推定实桥限速。

- [交互仿真报告](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/bridge-interactive.html) 可切换 13 组工况、移动速度滑块并定位峰值。下载后在浏览器打开。
- [各组峰值](peaks.csv) 与 [复算包](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/bridge-research.zip) 包含 6,513 个采样结果、Python 程序、加密复算和独立积分核对数据。
- [稿件和研究结果](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/research-results.zip) 保留证据卡原句、定位、数据、图件、绘图脚本、筛选与内审判断。分享包省略第三方论文全文及本地附件链接。复核原文请使用 DOI。

## 文献与证据

[桌面运行报告](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/report.html) 含 15 张操作截图，展示六阶段采用和核验过程。[文献时间图谱](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/atlas.html) 可按年份、引文关系和主题索引检查证据。两个 HTML 文件均可下载后离线打开。

| 样本 | 最终建卡 | 结果解读 |
| --- | --- | --- |
| [高铁主课题](case.csv) | 26/29 | 实引 23 篇，其中 21 篇用于背景，2 篇用于方法对照。[逐篇复核](main-review.md) |
| [Europe PMC 开放样本](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/pmc-audit.zip) | 50/50 | 首轮 49 篇，重试后 50 篇。相同书目用高铁题目再次筛选，初稿引用 14 篇，[独立复核](study50-review.md) 后保留 6 篇 |
| 跨来源样本 | 60/80 | 覆盖 57 个入口主机，最终建卡率为 75%。未获取的记录计入分母 |
| 本地 PDF 目录 | 100/101 | 1 份原件与题录的 DOI 不同，已隔离 |

样本之间有重合。开放样本的成功率不能外推到一般文献库，跨来源测试仍未达到 98%。入库、筛选和实际引用分别统计。文献用于研究背景和方法对照，定量结果来自本次仿真。

## 可复核材料

- [综合核验包](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/audit.zip) 含 86 项源码回归测试记录、分组样本、复试明细、脚本和独立复核意见。
- [平台检查](https://github.com/OmnixSI/SciFlow/raw/refs/tags/study-bridge-2026-12-12/verification.zip) 中的 Windows 桌面流程运行于 Wine 兼容层，macOS 只做静态包检查。主流程在 Linux 云桌面运行。
- [完整资料目录](https://github.com/OmnixSI/SciFlow/tree/study-bridge-2026-12-12) 还包含视频封面、逐篇清单和 [SHA-256 校验表](https://github.com/OmnixSI/SciFlow/blob/study-bridge-2026-12-12/SHA256SUMS.txt)。完整 ZIP 解压后可在该目录运行 `sha256sum -c SHA256SUMS.txt`。
