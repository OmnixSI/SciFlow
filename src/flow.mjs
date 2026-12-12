export const stages = [
  { id: 'topic', title: '选题与证据', code: 'T1–T5 · S1–S4', short: '选题证据', icon: 'search',
    text: '从已有题目或研究方向开始，记录可证伪的论断、检索边界和原文证据。' },
  { id: 'method', title: '方法与实验', code: 'S5–S7', short: '方法实验', icon: 'link',
    text: '组合方法、冻结最小验证方案，再分别登记实测与仿真数据。' },
  { id: 'figure', title: '分析与出图', code: 'S8', short: '分析出图', icon: 'chart',
    text: '用已登记的 CSV 作图，每张图附输入哈希、列、单位和可复跑的 Python 源码。' },
  { id: 'writing', title: '证据化写作', code: 'S9', short: '证据写作', icon: 'edit',
    text: '按目标期刊和证据写作，逐节标记文献、方法和运行结果。' },
  { id: 'review', title: '内审与修订', code: 'S9 · 内审', short: '内审修订', icon: 'review',
    text: '检查引用和结果，登记老师的逐条意见及学生的处理依据。' },
  { id: 'archive', title: '返修与归档', code: 'S10–S11', short: '返修归档', icon: 'archive',
    text: '跟踪投稿与返修，导出带清单的本地研究包。' },
];

export const sectionNames = {
  introduction: '引言',
  methods: '方法',
  results: '结果',
  discussion: '讨论与限制',
};

export const sourceNames = {
  field: '实测', simulation: '仿真', teaching: '教学合成',
};

export const providerNames = { local: '本地基础自动化', codex: 'ChatGPT · Codex CLI', deepseek: 'DeepSeek API', loopback: '本机模型' };
