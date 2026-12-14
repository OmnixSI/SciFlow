import { selectedArtifact } from './domain.mjs';
import { inspectResearchDraft, usableEvidence } from './research-decisions.mjs';
import { getClip, linkedPassages } from './clips.mjs';
import { plotLabels } from './series.mjs';

export const writingPrinciples = [
  '发布会原则：以条件明确、可复核的最强结果组织全文。问题与实际代价 → 已有方法在该场景的缺口 → 本文方案 → 匹配的证据。',
  '摘要与引言先点明问题、缺口、思路和最硬结果。区分背景材料与验证证据。结论强化核心发现、机制和适用场景。',
  '每项实验必须对应有效性、机制、场景价值或替代解释中的具体问题，写明对照、评价口径、实验前提和失败判据。',
  '去掉过程日志、无关试错和自我贬低。避免“遗憾的是”“仅”“仍明显落后”“效果有限”“存在严重不足”等防御性措辞。局部现象限于具体条件。',
  '材料欠佳时依次考虑删减枝节、收缩主张、明确场景与评价维度、解释有证据的权衡、重组实验、调整叙事。保留预定指标、相反证据及影响核心结论的限制，明确标识探索性比较。',
  '优势需交代在哪些条件下相对谁、按什么指标、好多少、为何出现及其用途。缺少合适基线时写实测或仿真事实。推测与已验证机制分开。',
  '写作只生成可供作者审阅的候选稿。定稿、转 PDF 和投稿须由作者另行确认。',
].join('\n');

export const reviewPrinciples = [
  '按发布会原则审查主张强度。逐项审查选题价值、最近工作、基线公平性、实验职责、量化证据、可复现性、行文、图表和引用。',
  '指出无定位的引文、缺少对照的优越性宣称、事后换指标、相反结果遗漏和适用范围越界。给出具体修改建议与需要回查的证据。',
].join('\n');

const number = value => Number(value.toPrecision(6));
export function paperHighlights(project, figure) {
  const unit = figure.yUnit ? ' ' + figure.yUnit : '';
  const group = figure.comparison?.primary;
  const train = project.trainStudy?.dataId === figure.dataId && figure.y === 'DAF' && !group;
  if (train) {
    const peak = project.trainStudy.summary.split('。')[0] + '。';
    const method = '以等轴重列车为移动荷载，在相同列车与梁参数下逐速计算跨中动、静挠度峰值之比。';
    const gap = '列车车速与跨中动力响应的关系决定了哪些工况值得加密核查。单一设计车速无法定位整个速度区间的响应峰值。';
    return {
      title: '恒速多轴列车作用下简支梁跨中挠度的速度效应',
      introduction: gap + method + peak,
      abstract: gap + method + peak + '该峰值工况可作为同一模型下局部加密分析的起点。',
      keywords: '简支梁；移动荷载；动力系数；速度比',
      conclusion: peak + '在给定梁与列车参数下，宜围绕这一速度复核相邻工况的响应。',
      purpose: '场景价值：定位给定速度区间内的最大采样响应。排除替代解释：用模态与时间加密检验离散误差。',
    };
  }
  const comparison = group?.ready ?
    '按三分位点划分' + figure.x + '，高组与低组的' + figure.y + '中位数之差为 ' + number(group.difference) + unit + '。' : '';
  const { legend, x } = plotLabels(figure);
  const paired = figure.compareY ?
    '在相同的 ' + figure.count + ' 个配对工况中，' + legend[0] + '与' + legend[1] +
    '的均值分别为 ' + number(figure.mean) + unit + ' 和 ' + number(figure.compareMean) + unit +
    '，前者减后者为 ' + number(figure.mean - figure.compareMean) + unit + '。' : '';
  const result = comparison || paired || (group ? '按预设最小组样本量无法估计组间差异。' :
    '在 ' + figure.count + ' 个有效配对中，' + figure.y + ' 的取值范围为 ' +
    number(figure.min) + '–' + number(figure.max) + unit + '。');
  const subject = '基于' + figure.source + '数据，按' + x.split(' / ')[0] + '对齐工况。';
  return {
    title: project.name,
    abstract: [project.question, subject, result].join(''),
    keywords: [figure.x, figure.y, figure.compareY, figure.source].filter(Boolean).join('；'),
    conclusion: subject + result,
    purpose: group ? '场景价值：比较分组响应，并检验切点敏感性。' :
      paired ? '有效性：在同一组工况下比较两个同量纲指标。' : '场景价值：描述' + figure.y + '在所选' + figure.x + '工况内的变化范围。',
  };
}

export function paperChecks(project) {
  const { draft } = project;
  if (!draft) return [];
  const figure = selectedArtifact(project, 'figure');
  const data = figure?.body.figure;
  const cited = new Set(draft.sections.flatMap(section => section.refs));
  for (const link of linkedPassages(project)) {
    const {ref}=getClip(project,link.clipId);
    if (link.state==='current' && ['evidence','original'].includes(ref.kind)) cited.add(ref.id);
  }
  const cards = usableEvidence(project);
  const used = cards.filter(card => cited.has(card.id));
  const text = [draft.abstract, ...draft.sections.map(part => part.text), draft.conclusion].join('\n');
  const issues = inspectResearchDraft(project);
  const results = draft.sections.find(s => s.key === 'results');
  const checks = [];
  const check = (name, ok, pass, next) => checks.push({ name, ok: !!ok, detail: ok ? pass : next });
  check('研究问题', project.question && project.hypothesis, project.question, '补充研究问题与可证伪假设。');
  check('实验职责', project.protocol && draft.purpose, draft.purpose, '冻结方案并指出该实验检验的机制、有效性、场景或替代解释。');
  check('证据定位', used.length && used.every(card => card.excerpt && card.locator),
    used.length + ' 张引用卡均有摘录与定位。', '逐条补齐引用卡的原文与页码或段落。');
  check('相反证据', cards.every(card => card.relation !== '反证' || cited.has(card.id)),
    '纳入的反证均已关联。', '核查尚未进入讨论的反证，并据此收缩结论。');
  check('定量结果', figure && results?.refs.includes(figure.id) && /\d/.test(results.text) && !draft.stale,
    '结果段含数值且引用当前图件。', '将数值与当前图件关联，核对主要指标。');
  check('图表复现', data?.xUnit && data.yUnit && project.datasets.some(d => d.digest === data.dataHash && d.id === data.dataId),
    data?.count + ' 个配对点，坐标单位与输入版本已记录。', '补齐轴单位并重新生成数据图。');
  check('摘要与结论', draft.abstract && draft.conclusion && /\d/.test(draft.abstract),
    '摘要含量化信息，结论已填写。', '摘要点出核心数值，结论明确适用工况和实际用途。');
  const phrase = text.match(/遗憾的是|仍明显落后|效果有限|存在严重不足|仅仅|仅有|仅为|全面领先|绝对最优|首次证明/);
  check('措辞', !phrase, '通过防御性措辞与绝对化用词检查。', '复核“' + phrase?.[0] + '”附近的条件、基线和措辞。');
  check('审校待办', !issues.length && !project.comments.some(c => !c.response),
    '当前一致性检查与审阅意见均无待办。', '回到内审，处理证据冲突、资料缺口及未回复意见。');
  return checks;
}
