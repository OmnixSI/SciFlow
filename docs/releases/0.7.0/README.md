# 0.7.0 验证记录

[桌面版下载](../../../README.md#下载桌面版)　·　[视频](https://github.com/OmnixSI/SciFlow/raw/refs/tags/binaries-v0.7.0/SciFlow-0.7.0.mp4)　·　[使用手册](../../desktop-v070.md)　·　[架构与产品对照](../../workflow-design.md)

2026 年 12 月 12 日，应用源码基线为 `8ed4867`。测试使用全新临时工作区、公开公式及教学数据。文档提交不改变应用资源。

## 结果与界面

| 检查 | 本次结果 |
| --- | --- |
| Node.js 与软件版本 | `v24.22.3` · `sciflow-desktop 0.7.0` |
| `npm run verify` | 161 项通过，0 失败，0 跳过 |
| 本机语义检索 | BGE 模型与词表校验通过。语义改写召回和排除无关记录的测试实际执行 |
| 研究桌面 | 6 阶段、4 角色、6 条读取回执、派生列、图件、证据归档和 9 份导出文件检查通过 |
| 专家与查新 | 本机生成模型独立回应两次。3 轮本机 BGE 检索，去重后 1 条原文。另有 1 次候选方向和 1 次可行性评阅 |
| 参数试算 | 3 组输入、2 组超出容差。本机复算相对偏差为 −10%、0%、+10%。重启后可复查试算与对应意见 |
| 原题复现 | 84 组、50,484 个工况点、98 点独立积分。两条带的峰值差在 30.51 m 到 30.52 m 间变号 |
| 外观与恢复 | 消息、公式、代码、附件预览及下载入口、窄屏、深色、取消、保存、重启恢复、三枚窗口按钮、独立进度岛 |
| 构建范围 | 在 Linux 解包核验两平台产物，在 Linux Electron 45.6.1 加载同一份应用资源跑桌面回归。没有完成 Windows 和 macOS 原生安装测试 |

| 暖纸点阵与会话 | 设置中的外观预览 |
| --- | --- |
| [![长消息与附件](conversation.png)](conversation.png) | [![暖纸设置](appearance.png)](appearance.png) |
| **独立专家对照** | **六阶段与分支** |
| [![独立专家](experts.png)](experts.png) | [![研究路线](route.png)](route.png) |
| **本机公式试算** | **试算与 AI 原话分离** |
| [![参数试算](pilot.png)](pilot.png) | [![评阅](review.png)](review.png) |

[查看高铁简支梁算例](bridge.png)　·　[独立进度岛用量页](island.png)　·　[宣传片封面原图](SciFlow-0.7.0-Cover.png)

### AI 与检索的验证边界

本机 BGE 使用固定的 [Xenova/bge-small-zh-v1.5 提交](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781)，安装脚本将下载内容和已有文件与固定哈希比较。

| 资源 | SHA-256 |
| --- | --- |
| `model.onnx` | `15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc` |
| `vocab.txt` | `45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c` |

独立试验使用临时部署的 Qwen3-4B-Instruct-2507 Q4_K_M 和 llama.cpp 本机服务，生成模型不随安装包分发。应用确认本机模型 ID、分发指定材料、分开记录两份回答及本人决定，随后启用本机查新、候选方向、试算和评阅。关闭并重开工作区后复验。

一次初测中，模型把相对于 4 的约 ±10% 偏差误述成约 ±4%。本版在表格里直接计算偏差，折叠模型中含数字的试算评语，并加入了[相应回归测试](../../../test/pilot.test.mjs)。专家原话仍需核对。一次数值正确的回答也不能证明不存在测量误差或研究已具新颖性。

公开学术接口在本次构建环境无法连接。OpenAlex、Crossref 与 Semantic Scholar 的正常、限流和失败路径由受控测试覆盖。这次影片中的三轮查新仅检索本机材料，未获得公开索引的实时查新结论。

### 简支梁研究的复现

[原题与评分维度索引](../../bridge-reproduction.md)　·　[下载 20 个文件的成果包](https://github.com/OmnixSI/SciFlow/raw/refs/tags/binaries-v0.7.0/SciFlow-0.7.0-Bridge.zip)

取 32 m 简支梁、基频 4 Hz、8 辆车和 2% 阻尼的恒速移动轴载算例。使用 17 个奇数阶模态，加密后比较速度比接近 1 和 0.5 的峰值，前者减后者。30.51 m 得 +0.000672，30.52 m 得 −0.004553。这两个离散车长夹住主峰切换区间，不能外推成通用的车辆设计阈值。

独立积分最大相对差约为 5.97 × 10⁻⁹。相似条件下基频组的无量纲曲线最大差约为 4.89 × 10⁻¹⁵。解压后独立运行复算脚本，8 份结果与基准逐字节一致。

## 如何复验

在仓库根目录使用 Node.js 24。

```sh
npm ci --no-audit --no-fund
npm run prepare:semantic
npm run verify
npm run prepare:bridge
npm run verify:bridge
npm run build:ui
```

在图形会话中，将 `APP` 指向平台上的 SciFlow 可执行文件。以下命令在临时工作区生成测试项目和截图。

```sh
node tools/desktop-smoke.mjs "$APP" ./dist/checks
node tools/workbench-smoke.mjs "$APP" ./dist/checks
node tools/reference-smoke.mjs "$APP" ./dist/checks
node tools/appearance-smoke.mjs "$APP" ./dist/checks
```

若已独立部署受信任的本机模型服务，且其支持 JSON 输出，可以选择执行一次真实对话测试。端口和模型 ID 需和本机服务完全一致。此步骤会把演示材料发送到指定本机服务。

```sh
node tools/local-model-smoke.mjs "$APP" ./dist/checks 9931 Qwen3-4B-Instruct
```

## 安装包核对

[发行文件校验清单](https://github.com/OmnixSI/SciFlow/blob/binaries-v0.7.0/SHA256SUMS.txt)

| 文件 | SHA-256 |
| --- | --- |
| `SciFlow-0.7.0.exe` | `dedd0b2d313bb32702e576d2800c49c4271cdaac24e9ed69a0a2a59a20708ce0` |
| `SciFlow-0.7.0.dmg` | `e2238ef46c9fe78fd66d6dfb0af34728fbff234c8aac32bce4a02769899f3679` |
| `SciFlow-0.7.0-Bridge.zip` | `232fdb1141b5aceb52363daae5f5f27267375c3eddc9bc9ffed96a628605efa4` |
| 包内 `app.asar` | `9da8c93e12555e94f90921a6e3c4f4476acf58ca0673e28d0f22cde0e6ef687b` |

- **Windows x64**　通过 [electron-builder NSIS 构建入口](../../../tools/build-win-linux.cjs) 交叉构建。提取安装器再展开内部的 `app-64.7z`，逐项比较未封装目录，检查安装器、主程序、卸载器的版本及 10 种尺寸的读书鸽图标。未作 Authenticode 签名。
- **macOS Apple Silicon**　用官方 Electron 45.6.1 ARM64 运行时和相同应用资源制作临时签名的 [应用包](../../../tools/pack-mac-preview.py) 和 [只读 HFS+ 镜像](../../../tools/pack-dmg-offline.py)。检查架构、签名资源、文件系统及镜像往返一致性，核对 270 个文件、14 个框架链接和应用及卷图标。磁盘映像在下载目录的显示图标还受 Finder 和下载程序影响。未通过 Apple 公证。
- **共同内容**　两个安装包中的 `app.asar` 相同。核对 1,747 个文件的完整性，其中有 21 份 `SKILL.md`。使用托管源代码和安装器时请分别核对哈希，签名和平台兼容性还需在目标操作系统实测。

下载后可在 PowerShell 中运行 `Get-FileHash .\SciFlow-0.7.0.exe -Algorithm SHA256`，在 Mac 终端运行 `shasum -a 256 SciFlow-0.7.0.dmg`。与清单不一致时请先重新下载，注意避免误下载 Git LFS 的文本指针。

后续在原生宿主机上可用 `npm run dist:win` 或 `npm run dist:mac` 构建。需要另行实测的行为包括首次启动的系统提示、安装和卸载、快捷方式与托盘、系统材质、跨显示器恢复和 Office 原生编辑。
