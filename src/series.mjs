// Keep the underlying CSV keys for lookup, while using typeset labels on the axes.
const knownColumns = new Map([
  ['temperature_c', ['°C', '温度']],
  ['baseline_error_mm', ['mm', '基线误差']],
  ['corrected_error_mm', ['mm', '修正误差']],
  ['speed_kmh', ['km/h', '列车速度']],
  ['speed_ratio', ['无量纲', '速度比 η']],
  ['DAF', ['无量纲', '动力系数 DAF']],
]);

export function columnInfo(name) {
  const [unit,label] = knownColumns.get(name) ?? ['',name];
  return { unit, label };
}

export function plotLabels(figure) {
  const label = (name, unit) => {
    const known = knownColumns.get(name);
    return known && known[0] === unit ? known[1] : name;
  };
  const axis = (name, unit) => label(name, unit) + (unit && unit !== '无量纲' ? ' / ' + unit : '');
  return {
    x: axis(figure.x, figure.xUnit),
    y: figure.compareY ? figure.yUnit || '' : axis(figure.y, figure.yUnit),
    legend: [figure.y, figure.compareY].filter(Boolean).map(name => label(name, figure.yUnit)),
  };
}

// Keep all column names as Python string literals, including quotes and line breaks.
export function pythonScript(figure, basename) {
  const columns = [figure.x, figure.y];
  if (figure.compareY) columns.push(figure.compareY);
  const labels = plotLabels(figure);
  const groups = figure.comparison?.primary;
  const marks = {
    line: 'ax.plot(x, y, color=blue, linewidth=1.5, marker="o" if len(x) <= 50 else None, markersize=3)',
    scatter: groups?.ready ? `low, high = ${Number(groups.lowCut)}, ${Number(groups.highCut)}
colors = [blue if v <= low else orange if v >= high else "#8B97A3" for v in x]
ax.scatter(x, y, color=colors, s=16)
for cut in (low, high):
    ax.axvline(cut, color="#7A8896", linestyle="--", linewidth=0.7)` : 'ax.scatter(x, y, color=blue, s=16)',
    bar: `groups = list(range(len(x)))
if len(columns) == 3:
    compare = values[2]
    first = ax.bar([i - 0.2 for i in groups], y, width=0.37, color=blue)
    second = ax.bar([i + 0.2 for i in groups], compare, width=0.37, color=orange)
    ax.legend([first, second], ${JSON.stringify(labels.legend)}, frameon=False, ncol=2, loc="lower center", bbox_to_anchor=(0.5, 1))
else:
    ax.bar(groups, y, width=0.68, color=blue)
ax.axhline(0, color="black", linewidth=0.7)
step = max(1, math.ceil(len(groups) / 20))
ax.set_xticks(groups[::step], [f"{v:.6g}" for v in x[::step]], rotation=45, ha="right")`,
  };
  const mark = Object.hasOwn(marks, figure.mark) ? marks[figure.mark] : marks.line;
  return String.raw`# SciFlow | ${String(figure.source).replace(/[\r\n]/g, ' ')}
import csv
import hashlib
import math
from pathlib import Path
import re

import matplotlib.pyplot as plt
from matplotlib import font_manager

root = Path(__file__).resolve().parent
path = root / "data" / ${JSON.stringify(basename)}
if hashlib.sha256(path.read_bytes()).hexdigest() != ${JSON.stringify(figure.dataHash)}:
    raise ValueError("CSV checksum mismatch")


def numeric(value):
    value = value.strip()
    if re.fullmatch(r"[+-]?(?:[0-9]+[.]?[0-9]*|[.][0-9]+)(?:[eE][+-]?[0-9]+)?", value):
        return float(value)
    return float("nan")


columns = ${JSON.stringify(columns)}
with path.open(encoding="utf-8-sig", newline="") as handle:
    rows = (r for r in csv.reader(handle) if r and (len(r) > 1 or r[0].strip()))
    header = [name.strip() for name in next(rows)]
    indices = [header.index(name) for name in columns]
    selected = ([numeric(row[i]) for i in indices] for row in rows)
    valid = [row for row in selected if all(map(math.isfinite, row))]
if len(valid) != ${Number(figure.count)}:
    raise ValueError("Paired observation count mismatch")
values = list(zip(*valid))
x, y = values[:2]

available = {f.name for f in font_manager.fontManager.ttflist}
preferred = ["Times New Roman", "SimSun", "Noto Serif CJK SC", "PingFang SC", "Microsoft YaHei",
             "SimHei", "Noto Sans CJK SC", "Noto Serif CJK JP", "Noto Sans CJK JP"]
plt.rcParams.update({
    "font.family": [name for name in preferred if name in available] + ["DejaVu Sans"],
    "font.size": 10, "text.parse_math": False, "svg.fonttype": "none",
    "axes.spines.right": False, "axes.spines.top": False,
})
blue, orange = "#1D5B88", "#D87935"
fig, ax = plt.subplots(figsize=(7.2, 3.8), layout="constrained")
ax.set_axisbelow(True)
ax.grid(axis="y", color="#DEE4EA", linewidth=0.6)
${mark}
ax.set(xlabel=${JSON.stringify(labels.x)}, ylabel=${JSON.stringify(labels.y)})
fig.savefig(root / "figure-reproduced.png", dpi=600)
fig.savefig(root / "figure-reproduced.svg")
plt.close(fig)
`;
}
