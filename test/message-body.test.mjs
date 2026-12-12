import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFragment } from 'parse5';
import { messageBody } from '../ui/message-body.mjs';

test('conversation renders structured Markdown and citations without interpreting code', () => {
  const source = [
    '## 研究结果', '', '第一段**粗体**与 *斜体* [1, 2]。', '', '第二段【3–5】。', '',
    '> 结论 [P01]', '', '1. 建模', '2. 验证', '', '- 车速', '- 荷载', '',
    '参数 | 结果', ':--- | ---:', '速度 | 361.44', '',
    '\u0060[1] $x$\u0060', '', '~~~python', 'print("<tag> [1] $x$")', '~~~',
  ].join('\n');
  const html = messageBody(source);
  assert.match(html, /<h2>研究结果<\/h2>/);
  assert.match(html, /<p>第一段<strong>粗体<\/strong>与 <em>斜体<\/em>/);
  assert.equal(html.match(/class="message-citation"/g).length, 3);
  assert.match(html, /<blockquote>[\s\S]*\[P01\][\s\S]*<\/blockquote>/);
  assert.match(html, /<ol>[\s\S]*<li>验证<\/li>/);
  assert.match(html, /<ul>[\s\S]*<li>车速<\/li>/);
  assert.match(html, /<div class="message-table"><table>[\s\S]*<td class="align-right">361\.44<\/td>/);
  assert.match(html, /<code>\[1\] \$x\$<\/code>/);
  assert.match(html, /<pre><code class="language-python">print\(&quot;&lt;tag&gt; \[1\] \$x\$/);
  assert.doesNotMatch(html, /<math| style=/);
  assert.equal(messageBody(null), '');
});

test('TeX is rendered as native MathML with intact text around inline and displayed expressions', () => {
  const html = messageBody(String.raw`速度比 $x_i$，频率 \(f^2\)。

$$
\frac{v}{f_1 D}
$$

\[\sqrt{x}\]

另有 $$y=1$$ 和 \[a+b\]。

费用 $10 或 $20。`);
  assert.equal(html.match(/<math /g).length, 6);
  assert.equal(html.match(/display="block"/g).length, 4);
  assert.match(html, /<msub>.*<mi>x<\/mi>/);
  assert.match(html, /<msup>.*<mi>f<\/mi>/);
  assert.match(html, /<mfrac>/);
  assert.match(html, /<msqrt>/);
  assert.match(html, /费用 \$10 或 \$20。/);
  assert.doesNotMatch(html, / style=|katex-html|<link/);
});

test('untrusted Markdown, HTML, table content and TeX cannot insert active elements or attributes', () => {
  const html = messageBody([
    '<img src=x onerror=alert(1)><script>alert(2)</script>', '',
    '![图](https://example.org/x.png) [链接](javascript:alert(1)) <https://example.org> [文献](https://example.org)',
    '[源]: https://example.org', '',
    '标题 | 值', '--- | ---', '[1] | <svg onload=alert(3)>', '',
    '~~~x"onmouseover="oops', '<a href="/x">危险</a>', '~~~', '',
    '$\\href{https://example.org}{x}$ $\\includegraphics{https://example.org/a}$',
    '$\\htmlStyle{position:fixed}{x}$ $\\text{</mtext><img src=x>}$',
    '$\\url{javascript:alert(1)}$ $\\def\\x{\\x}\\x$ $\\bad{<iframe>}$',
  ].join('\n'));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<code class="math-source">\\href/);
  const visit = node => {
    assert.ok(!['a', 'img', 'script', 'link', 'style', 'iframe', 'object', 'svg', 'embed'].includes(node.tagName));
    for (const item of node.attrs ?? []) assert.doesNotMatch(item.name, /^(?:on|href|src|style|data-)/i);
    node.childNodes?.forEach(visit);
  };
  visit(parseFragment(html));
});

test('long messages preserve their tail and malformed equations stay readable', () => {
  const source = '核对跨中挠度。'.repeat(5000) + '\n\n$\\frac{1}$\n\n$' + 'x'.repeat(5000) + '$\n\n结尾';
  const html = messageBody(source);
  assert.equal(html.match(/跨中挠度/g).length, 5000);
  assert.equal(html.match(/class="math-source"/g).length, 2);
  assert.match(html, /<p>结尾<\/p>/);
});
