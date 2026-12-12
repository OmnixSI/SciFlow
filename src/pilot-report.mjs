// Shared by the renderer and the explicitly authorized model preview.
// Derived display values never enter the versioned input or tolerance test.
export function deviationPercent(value, expected) {
  if (!Number.isFinite(value) || !Number.isFinite(expected) || !expected) return null;
  const delta = value - expected;
  const ratio = Number.isFinite(delta)
    ? delta / Math.abs(expected)
    : value / Math.abs(expected) - Math.sign(expected);
  const percent = ratio * 100;
  return Number.isFinite(percent) ? Number(percent.toPrecision(12)) : null;
}

export function pilotForReview(verified) {
  return {
    ...verified,
    checks: verified.checks.map(row => ({
      ...row,
      deviationPercent: deviationPercent(row.value, verified.expected),
    })),
  };
}

// There is no reliable way to infer units or denominators from free text.
// Never use a numeric claim from the model as the computed trial summary.
// Preserve its original wording, with a deliberate reveal for inspection.
export function reviewSections(assessment) {
  const visible = [], inspect = [];
  for (const [key, label] of [['advice','可行性建议'], ['counter','反例与证据缺口'], ['next','下一步验证']]) {
    const text = assessment?.[key]?.trim();
    if (!text) continue;
    const quantitative = /[\p{Number}%％‰]|百分之|千分之|[零〇一二三四五六七八九十百千万亿两半]+(?:倍|成|分之|个点|个百分点)/u.test(text);
    (assessment.pilotDigest && quantitative ? inspect : visible).push({key, label, text});
  }
  return {visible, inspect};
}
