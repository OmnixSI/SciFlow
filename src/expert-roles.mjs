// Labels and responsibilities are shared by the consent card, the runner and the route view.
export const expertRoles = {
  idea: { name: '选题顾问', icon: 'bulb', intent: '提出不同的可证伪方向，逐个写清相近做法、可能增量、对照和最便宜的验证。' },
  search: { name: '文献查新', icon: 'search', intent: '给出同义词、最近工作和可能撞题的检索式。没有检索回执时只提出计划。' },
  reader: { name: '原文核对', icon: 'book', intent: '定位原句，说明研究对象、限定条件、是否足以支撑判断。' },
  method: { name: '方法设计', icon: 'flask', intent: '设计可实施的对照、主要终点、量纲、留出方案、误差上限与停止条件。' },
  data: { name: '数值复核', icon: 'plot', intent: '逐行核对读数、单位和分母。区分计算记录、测量数据与推断，明确误差。' },
  writer: { name: '论文写作', icon: 'pen', intent: '以问题、缺口、方法和最强结果组织句子，叙述与证据强度一致，列出可回查的来源。' },
  skeptic: { name: '反证审查', icon: 'review', intent: '独立检验替代解释与反例，提出能推翻当前主张的最小实验。' },
};

// Match only leading mentions. Quoted notes and email addresses inside the
// question stay part of the text, and the consent screen is always required.
export function addressedExperts(input) {
  let question = String(input ?? '').trim();
  const roles = new Set();
  while (/^[@＠]/u.test(question)) {
    const rest = question.slice(1).trimStart();
    const match = Object.entries(expertRoles).find(([role, expert]) =>
      rest.startsWith(expert.name) || (rest.startsWith(role) && !/[a-zA-Z]/.test(rest[role.length] ?? '')));
    if (!match) break;
    const [role, expert] = match;
    roles.add(role);
    question = rest.slice(rest.startsWith(expert.name) ? expert.name.length : role.length)
      .replace(/^[，、,:：\s]+/u, '');
  }
  return { question, roles: [...roles] };
}
