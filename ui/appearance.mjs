import { appearanceThemes, appearanceVariables, builtInThemes, communityMode, normalizeAppearance, resolveAppearance, t3Themes } from '../src/appearance.mjs';

const swatches = [
  ['靛紫', '#5054b8'], ['海蓝', '#266b9f'], ['青绿', '#297875'], ['松绿', '#36644d'],
  ['赭棕', '#845a32'], ['霞红', '#a44558'], ['墨灰', '#454d5b'],
];
let preview = null;
let renderedKey;

const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

export function paintAppearance(saved) {
  const appearance = preview ?? normalizeAppearance(saved);
  const key = appearance.mode + '/' + appearance.accent;
  if (renderedKey === key) return;
  const palette = resolveAppearance(appearance);
  const root = document.documentElement;
  root.dataset.appearance = palette.mode;
  root.dataset.scheme = palette.scheme;
  for (const [name, value] of Object.entries(appearanceVariables(palette))) root.style.setProperty(name, value);
  renderedKey = key;
  root.dispatchEvent(new Event('sciflow:appearance'));
}

function sample(mode) {
  return '<span class="theme-sample" data-theme="' + mode + '" aria-hidden="true"><i></i><i></i><i></i></span>';
}

function communityCard(theme, index) {
  const variants = ['light', 'dark'].filter(scheme => theme.variants[scheme]).map(scheme => {
    const label = scheme === 'light' ? '浅色' : '深色';
    const mode = communityMode(theme.id, scheme);
    return '<button type="button" class="theme-variant" data-mode="' + mode + '" aria-pressed="false" aria-label="' +
      escape(theme.label) + ' · ' + label + '">' + sample(mode) + '<span>' + label + '</span></button>';
  }).join('');
  return '<article class="theme-catalog-card"><div class="theme-catalog-name"><span>' + (index + 1) +
    '</span><strong title="' + escape(theme.label) + '">' + escape(theme.label) + '</strong></div>' +
    '<p class="detail">' + escape(theme.author) + ' · ' + theme.likes + ' 赞</p>' +
    '<div class="theme-variants" role="group" aria-label="' + escape(theme.label) + '">' + variants + '</div></article>';
}

export function editAppearance(openForm, readSaved, save) {
  let { mode, accent } = normalizeAppearance(readSaved());
  const modes = Object.entries(builtInThemes).map(([id, theme]) =>
    '<label class="theme-mode"><input type="radio" name="builtInMode" value="' + id + '">' +
    '<span class="theme-mode-body">' + sample(id) + '<strong>' + theme.label + '</strong><small>' +
    theme.description + '</small></span></label>'
  ).join('');
  const colors = swatches.map(([label, hex]) =>
    '<button type="button" class="theme-swatch" data-swatch="' + hex + '" aria-label="' + label + '" title="' + label +
    ' ' + hex.toUpperCase() + '" aria-pressed="false"><span aria-hidden="true">✓</span></button>'
  ).join('');
  const form = openForm('外观设置',
    '<div class="theme-origin" role="group" aria-label="主题来源">' +
    '<button type="button" class="theme-origin-button" data-library="builtIn" aria-controls="built-in-themes">内置主题</button>' +
    '<button type="button" class="theme-origin-button" data-library="community" aria-controls="community-themes">T3 Themes</button></div>' +
    '<fieldset id="built-in-themes" class="theme-picker" data-library-panel="builtIn"><legend class="visually-hidden">内置主题</legend>' +
    '<div class="theme-modes">' + modes + '</div></fieldset>' +
    '<section id="community-themes" data-library-panel="community" hidden>' +
    '<div class="theme-catalog-head"><strong>T3 Themes 点赞榜</strong><span class="detail">' + t3Themes.length + ' 款</span></div>' +
    '<div class="theme-catalog" tabindex="0" role="region" aria-label="T3 Themes 社区主题">' +
    t3Themes.map(communityCard).join('') + '</div></section>' +
    '<fieldset class="theme-picker theme-accent"><legend>主题色</legend>' +
    '<div class="theme-swatches" role="group" aria-label="推荐颜色">' + colors + '</div>' +
    '<div class="theme-color-row"><label class="theme-color-custom"><input type="color" name="color">' +
    '<span>自选颜色</span></label><output class="theme-hex"></output>' +
    '<button type="button" class="btn ghost" data-reset-accent>使用模式默认色</button></div>' +
    '<p class="theme-color-note detail" role="status"></p></fieldset>',
    () => save({ mode, accent }), { wide: true });
  const color = form.elements.color;
  const swatchButtons = Array.from(form.querySelectorAll('[data-swatch]'));
  const builtInModes = Array.from(form.querySelectorAll('input[name="builtInMode"]'));
  const communityModes = Array.from(form.querySelectorAll('button[data-mode]'));
  const libraryButtons = Array.from(form.querySelectorAll('button[data-library]'));
  const libraryPanels = Array.from(form.querySelectorAll('[data-library-panel]'));
  for (const button of swatchButtons) button.style.setProperty('--swatch', button.dataset.swatch);
  for (const tile of form.querySelectorAll('[data-theme]')) {
    const { wash, paper, accent } = appearanceThemes[tile.dataset.theme];
    tile.style.setProperty('--sample-shell', wash);
    tile.style.setProperty('--sample-pane', paper);
    tile.style.setProperty('--sample-accent', accent);
  }
  const setLibrary = library => {
    for (const button of libraryButtons) button.setAttribute('aria-pressed', String(button.dataset.library === library));
    for (const panel of libraryPanels) panel.hidden = panel.dataset.libraryPanel !== library;
  };
  const update = () => {
    preview = { mode, accent };
    const palette = resolveAppearance(preview);
    color.value = palette.chosen;
    for (const input of builtInModes) input.checked = input.value === mode;
    for (const button of communityModes) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    for (const button of swatchButtons) button.setAttribute('aria-pressed', String(button.dataset.swatch === accent));
    form.querySelector('.theme-hex').textContent = palette.chosen.toUpperCase();
    form.querySelector('.theme-color-note').textContent = palette.action === palette.chosen ? '' : '按钮和链接色已调整至易读的对比度。';
    paintAppearance(readSaved());
  };
  form.addEventListener('input', event => {
    if (event.target === color) accent = color.value;
    if (event.target.name === 'builtInMode') mode = event.target.value;
    if (event.target === color || event.target.name === 'builtInMode') update();
  });
  form.addEventListener('click', event => {
    const button = event.target.closest('button[data-library], button[data-mode], button[data-swatch], button[data-reset-accent]');
    if (!button) return;
    if (button.dataset.library) return setLibrary(button.dataset.library);
    if (button.dataset.mode) mode = button.dataset.mode;
    else accent = button.dataset.swatch ?? null;
    update();
  });
  form.closest('dialog').addEventListener('close', () => {
    preview = null;
    paintAppearance(readSaved());
  }, { once: true });
  setLibrary(appearanceThemes[mode].communityId ? 'community' : 'builtIn');
  update();
  const selected = builtInModes.find(input => input.checked) ?? communityModes.find(button => button.dataset.mode === mode);
  selected?.focus();
}
