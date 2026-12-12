import MarkdownIt from 'markdown-it';
import { tex } from '@mdit/plugin-tex';
import katex from 'katex';

// The conversation accepts pasted papers and model output. Keep links, image
// URLs, and HTML as inert text, including inside blockquotes and table cells.
const markdown = new MarkdownIt({ html: false, breaks: true, linkify: false })
  .disable(['autolink', 'link', 'image', 'reference']);
const escape = markdown.utils.escapeHtml;

function formula(source, displayMode, tag = 'div') {
  const fallback = () => '<code class="math-source">' + escape(source) + '</code>';
  let rendered;
  try {
    rendered = source.length > 4096 ? fallback() : katex.renderToString(source, {
      displayMode, output: 'mathml', strict: 'error', throwOnError: true,
      maxExpand: 200, maxSize: 20,
      // Reject commands such as \href and \includegraphics even through macros.
      trust() { throw new Error('External TeX content'); },
    });
    // Some decorative TeX commands emit CSS even in MathML mode. SciFlow
    // disallows inline styles, so preserve those expressions as source instead.
    if (/<[^>]*\sstyle="/i.test(rendered)) rendered = fallback();
  } catch {
    rendered = fallback();
  }
  return displayMode ? '<' + tag + ' class="message-equation">' + rendered + '</' + tag + '>' : rendered;
}

markdown.use(tex, { delimiters: 'all', render: (value, display) => formula(value, display) });

// Display delimiters sometimes occur in the middle of an answer. A span
// keeps the enclosing paragraph valid; the block plugin handles full lines.
markdown.inline.ruler.before('escape', 'display_in_paragraph', (state, silent) => {
  if (silent) return false;
  const opening = state.src.slice(state.pos, state.pos + 2);
  if (opening !== '$$' && opening !== '\\[') return false;
  const start = state.pos + 2;
  const closing = opening === '$$' ? '$$' : '\\]';
  const end = state.src.indexOf(closing, start);
  if (end <= start || end + 2 > state.posMax) return false;
  const token = state.push('display_in_paragraph', '', 0);
  token.content = state.src.slice(start, end);
  state.pos = end + 2;
  return true;
});

const rules = markdown.renderer.rules;
rules.display_in_paragraph = (tokens, index) => formula(tokens[index].content, true, 'span');
rules.table_open = () => '<div class="message-table"><table>\n';
rules.table_close = () => '</table></div>\n';
for (const tag of ['th', 'td']) {
  rules[tag + '_open'] = (tokens, index) => {
    const align = tokens[index].attrGet('style')?.match(/^text-align:(left|center|right)$/)?.[1];
    return '<' + tag + (align ? ' class="align-' + align + '"' : '') + '>';
  };
}

// Decorate plain text tokens only. Numeric references in code and TeX stay literal.
const citation = /[\[【［](?:(?:[EPS]|来源|证据|文献|Ref\.?)\s*)?\d{1,4}(?:\s*[,，、–—-]\s*[EPS]?\d{1,4})*[\]】］](?!\()/giu;
rules.text = (tokens, index) => escape(tokens[index].content)
  .replace(citation, '<sup class="message-citation">$&</sup>');

export function messageBody(raw) {
  return markdown.render(String(raw ?? '').toWellFormed());
}
