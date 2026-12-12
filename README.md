# 高速铁路简支梁 · 移动荷载

SciFlow 0.5.4-preview.3 的云端研究案例，记录于 2026 年 12 月 12 日。此快照只收录研究材料和演示。可从 [仓库首页](https://github.com/OmnixSI/SciFlow) 访问软件项目。

| 资料 | 查看方法 |
| --- | --- |
| [宣传片](SciFlow-Research.mp4) · [封面](SciFlow-Cover.png) | 下载 MP4 播放。64 秒，1080p，60 帧，界面实拍截图与动画合成 |
| [科研报告](bridge-report.pdf) · [交互曲线](bridge-interactive.html) | 查看四页分析，或下载 HTML 在浏览器中调整车速和工况 |
| [运行报告](report.html) · [知识图谱](atlas.html) | 下载后在浏览器打开，查看六阶段操作、分样本复测及证据定位 |
| [研究结果](research-results.zip) | 含草稿、数据、图件、证据筛选、内审判断及研究记录。已去掉第三方论文原件、全文文本和本地附件链接 |
| [复算材料](bridge-research.zip) | Python 程序、13 组工况、6,513 个采样结果、逐点复核及交互报告 |
| [主课题](case.csv) · [引用复核](main-review.md) | 29 条题录中 26 条建卡，23 篇入稿。21 篇用于背景，2 篇用于方法对照 |
| [独立书目](study50.csv) · [语义筛选](semantic.csv) · [引用复核](study50-review.md) | 另行测试的样本，复用资料的结果不能叠加 |
| [综合审计](audit.zip) · [Europe PMC](pmc-audit.zip) · [打包与运行核验](verification.zip) | 综合包已包含后两项。Windows 使用 Wine 兼容层，macOS 仅做静态核验 |
| [校验清单](SHA256SUMS.txt) | 解压完整快照后，在本目录运行 `sha256sum -c SHA256SUMS.txt` |

## 工况与边界

[501 个速度点](bridge.csv)覆盖 72–432 km/h。跨度 32 m、一阶频率 4 Hz、8 辆编组、车长 25 m、轴距 2.5 m、阻尼比 2%。动力系数采用跨中动挠度绝对峰值与同列车静挠度峰值之比。在此采样网格内，361.44 km/h 处得到最大值 2.55137。该结果用于比较模型响应，不可直接推定实桥限速。[查看 13 组工况的峰值](peaks.csv)

![速度比与跨中挠度动力系数](speed.png)

跨来源测试最终建卡 60/80，独立 Europe PMC 开放样本重试后达到 50/50。两者的取样范围不同。稿件和自动筛选仍需研究者复核。
