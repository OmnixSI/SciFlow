import { appearanceThemes, normalizeAppearance, resolveAppearance } from '../src/appearance.mjs';

const swatches = [
  ['靛紫', '#5054b8'], ['海蓝', '#266b9f'], ['青绿', '#297875'], ['松绿', '#36644d'],
  ['赭棕', '#845a32'], ['霞红', '#a44558'], ['墨灰', '#454d5b'],
];
let preview = null;
let renderedKey;

export function paintAppearance(saved) {
  const appearance = preview ?? normalizeAppearance(saved);
  const key = appearance.mode + '/' + appearance.accent;
  if (renderedKey === key) return;
  const palette = resolveAppearance(appearance);
  const root = document.documentElement;
  root.dataset.appearance = palette.mode;
  const colors = {
    'background-default': palette.wash,
    'background-paper': palette.paper,
    'text-primary': palette.ink,
    'text-secondary': palette.muted,
    divider: palette.line,
    'primary-main': palette.action,
    'primary-dark': palette.actionHover,
  };
  for (const [name, value] of Object.entries(colors)) root.style.setProperty('--mui-palette-' + name, value);
  renderedKey = key;
}

export function editAppearance(openForm, readSaved, save) {
  const saved = normalizeAppearance(readSaved());
  let accent = saved.accent;
  const modes = Object.entries(appearanceThemes).map(([id, theme]) =>
    '<label class="theme-mode"><input type="radio" name="mode" value="' + id + '"' +
    (saved.mode === id ? ' checked' : '') + '><span class="theme-mode-body">' +
    '<span class="theme-sample" data-theme="' + id + '" aria-hidden="true">' +
    '<i></i><i></i><i></i></span><strong>' + theme.label + '</strong><small>' + theme.description + '</small></span></label>'
  ).join('');
  const colors = swatches.map(([label, hex]) =>
    '<button type="button" class="theme-swatch" data-swatch="' + hex + '" aria-label="' + label + '" title="' + label +
    ' ' + hex.toUpperCase() + '" aria-pressed="false"><span aria-hidden="true">✓</span></button>'
  ).join('');
  const form = openForm('外观设置',
    '<fieldset class="theme-picker"><legend>界面模式</legend><div class="theme-modes">' + modes +
    '</div></fieldset><fieldset class="theme-picker"><legend>主题色</legend>' +
    '<div class="theme-swatches" role="group" aria-label="推荐颜色">' + colors + '</div>' +
    '<div class="theme-color-row"><label class="theme-color-custom"><input type="color" name="color">' +
    '<span>自选颜色</span></label><output class="theme-hex"></output>' +
    '<button type="button" class="btn ghost" data-reset-accent>使用模式默认色</button></div>' +
    '<p class="theme-color-note detail" role="status"></p></fieldset>',
    ({ mode }) => save({ mode, accent }));
  const color = form.elements.color;
  const swatchButtons = Array.from(form.querySelectorAll('[data-swatch]'));
  for (const button of swatchButtons) button.style.setProperty('--swatch', button.dataset.swatch);
  for (const sample of form.querySelectorAll('[data-theme]')) {
    const { wash, paper, accent } = appearanceThemes[sample.dataset.theme];
    sample.style.setProperty('--sample-shell', wash);
    sample.style.setProperty('--sample-pane', paper);
    sample.style.setProperty('--sample-accent', accent);
  }
  const update = () => {
    preview = { mode: form.elements.mode.value, accent };
    const palette = resolveAppearance(preview);
    color.value = palette.chosen;
    for (const button of swatchButtons) button.setAttribute('aria-pressed', String(button.dataset.swatch === accent));
    form.querySelector('.theme-hex').textContent = palette.chosen.toUpperCase();
    form.querySelector('.theme-color-note').textContent = palette.action === palette.chosen ? '' : '应用会适当加深按钮和链接色，便于阅读。';
    paintAppearance(readSaved());
  };
  form.addEventListener('input', event => {
    if (event.target === color) accent = color.value;
    if (event.target === color || event.target.name === 'mode') update();
  });
  form.addEventListener('click', event => {
    const button = event.target.closest('button[data-swatch], button[data-reset-accent]');
    if (!button) return;
    accent = button.dataset.swatch ?? null;
    update();
  });
  form.closest('dialog').addEventListener('close', () => {
    preview = null;
    paintAppearance(readSaved());
  }, { once: true });
  update();
  form.querySelector('input[name="mode"]:checked').focus();
}
