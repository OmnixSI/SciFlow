import { parseCsv, numericCsvValue, requireText } from './domain.mjs';

const precedence = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3 };
const operators = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '^': (a, b) => a ** b,
};

function compile(expression, columns) {
  const tokens = [];
  const used = new Set();
  const pattern = /(\[[^\]\r\n]+\])|(?:\d+\.?\d*|\.\d+)(?:e[+\-−]?\d+)?|[()+*/^\-−]|\s+|./gi;
  for (const [spelling, columnToken] of expression.matchAll(pattern)) {
    const token = columnToken ?? spelling.replaceAll('−', '-');
    if (!token.trim()) continue;
    if (token.startsWith('[') && token.endsWith(']')) {
      const column = token.slice(1, -1);
      const index = columns.indexOf(column);
      if (index < 0) throw new Error('公式引用了未知列「' + column + '」。');
      used.add(column);
      tokens.push({ type: 'column', index });
    } else if (Number.isFinite(numericCsvValue(token))) {
      tokens.push({ type: 'literal', value: Number(token) });
    } else if (token === '(' || token === ')' || Object.hasOwn(precedence, token)) {
      tokens.push({ type: token });
    } else {
      throw new Error('公式只支持 [列名]、数字、括号及 + − * / ^。');
    }
  }

  let cursor = 0;
  function term() {
    const token = tokens[cursor++];
    if (!token) throw new Error('公式缺少数字或输入列。');
    if (token.type === 'literal') return () => token.value;
    if (token.type === 'column') return row => numericCsvValue(row[token.index]);
    if (token.type === '+' || token.type === '-') {
      const operand = expressionAt(3);
      return token.type === '-' ? row => -operand(row) : operand;
    }
    if (token.type !== '(') throw new Error('公式缺少数字、输入列或左括号。');
    const inner = expressionAt(1);
    if (tokens[cursor++]?.type !== ')') throw new Error('公式括号不配对。');
    return inner;
  }
  function expressionAt(level) {
    let result = term();
    while (tokens[cursor] && precedence[tokens[cursor].type] >= level) {
      const operator = tokens[cursor++].type;
      const left = result;
      const right = expressionAt(precedence[operator] + (operator === '^' ? 0 : 1));
      result = row => {
        const first = left(row), second = right(row);
        // Preserve invalid input even when a later operation, such as a zero power, could mask it.
        return Number.isFinite(first) && Number.isFinite(second) ? operators[operator](first, second) : NaN;
      };
    }
    return result;
  }
  const evaluate = expressionAt(1);
  if (cursor !== tokens.length) throw new Error('请在数字或输入列之间添加运算符。');
  if (!used.size) throw new Error('至少引用一个原始数值列。');
  return { evaluate, used: [...used] };
}

function cell(value) {
  return /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

export function calculateColumn(raw, options) {
  const column = requireText(options.column, '结果列名', 100);
  const formula = String(options.formula ?? '').trim();
  if (!formula || formula.length > 480) throw new Error('请输入 1–480 字符的计算式。');
  const { columns, rows } = parseCsv(raw);
  if (columns.includes(column) || columns.length >= 100 || /[\r\n\[\]]/.test(column)) {
    throw new Error('结果列名须唯一，不能包含方括号或换行。CSV 最多 100 列。');
  }
  const { evaluate, used } = compile(formula, columns);
  const values = rows.map(row => evaluate(row));
  const valid = values.filter(Number.isFinite).length;
  if (valid < 2) throw new Error('至少需要两行可用计算结果。请核对输入列、缺失值和除数。');
  const table = [[...columns, column], ...rows.map((row, i) =>
    [...row, Number.isFinite(values[i]) ? String(values[i]) : ''])];
  const csv = table.map(row => row.map(cell).join(',')).join('\n') + '\n';
  return { csv, column, formula, used, valid, missing: rows.length - valid };
}
