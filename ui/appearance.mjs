import { readingSettings } from './writing/settings.mjs';
import { appearanceThemes, appearanceVariables, builtInThemes, communityMode, defaultTexture, normalizeAppearance, resolveAppearance, t3Themes } from '../src/appearance.mjs';

const swatches = [
  ['靛紫', '#5054b8'], ['海蓝', '#266b9f'], ['青绿', '#297875'], ['松绿', '#36644d'],
  ['琥珀', '#b75c00'], ['赭棕', '#845a32'], ['霞红', '#a44558'], ['墨灰', '#454d5b'],
];
let preview = null;
let renderedKey;

const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

export function paintAppearance(saved) {
  const appearance = preview ?? normalizeAppearance(saved);
  const key = appearance.mode + '/' + appearance.accent + '/' + appearance.texture;
  if (renderedKey === key) return;
  const palette = resolveAppearance(appearance);
  const root = document.documentElement;
  root.dataset.appearance = palette.mode;
  root.dataset.texture = palette.texture;
  root.dataset.accent = palette.chosen;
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

export function resetAppearance(saved) {
  preview = null;
  paintAppearance(saved);
}

export function appearanceDraft(saved) {
  return { ...(preview ?? normalizeAppearance(saved)) };
}

export function appearancePanel(sampleConversation, prefs, material) {
  const modes = Object.entries(builtInThemes).map(([id, theme]) =>
    '<label class="theme-mode"><input type="radio" name="builtInMode" value="' + id + '">' +
    '<span class="theme-mode-body">' + sample(id) + '<strong>' + theme.label + '</strong><small>' +
    theme.description + '</small></span></label>'
  ).join('');
  const colors = swatches.map(([label, hex]) =>
    '<button type="button" class="theme-swatch" data-swatch="' + hex + '" aria-label="' + label + '" title="' + label +
    ' ' + hex.toUpperCase() + '" aria-pressed="false"><span aria-hidden="true">✓</span></button>'
  ).join('');
  return '<form id="appearance-editor" class="appearance-editor"><div class="theme-controls">' +
    '<div class="theme-section-title"><h2>工作区主题</h2><div class="theme-origin" role="group" aria-label="主题来源">' +
    '<button type="button" class="theme-origin-button" data-library="builtIn" aria-controls="built-in-themes">内置主题</button>' +
    '<button type="button" class="theme-origin-button" data-library="community" aria-controls="community-themes">T3 Themes</button></div></div>' +
    '<fieldset id="built-in-themes" class="theme-picker" data-library-panel="builtIn"><legend class="visually-hidden">内置主题</legend>' +
    '<div class="theme-modes">' + modes + '</div></fieldset>' +
    '<section id="community-themes" data-library-panel="community" hidden>' +
    '<div class="theme-catalog-head"><strong>T3 Themes 点赞榜</strong><span class="detail">' + t3Themes.length + ' 款</span></div>' +
    '<div class="theme-catalog" tabindex="0" role="region" aria-label="T3 Themes 社区主题">' +
    t3Themes.map(communityCard).join('') + '</div></section>' +
    '<fieldset class="theme-picker theme-texture"><legend>工作区底纹</legend>' +
    ['dots','solid'].map(id => '<label><input type="radio" name="texture" value="' + id + '"><span>' +
      '<i class="texture-icon ' + id + '"></i>' + (id === 'dots' ? '点阵' : '纯色') + '</span></label>').join('') +
    '</fieldset><fieldset class="theme-picker theme-accent"><legend>主题色</legend>' +
    '<div class="theme-swatches" role="group" aria-label="推荐颜色">' + colors + '</div>' +
    '<div class="theme-color-row"><label class="theme-color-custom"><input type="color" name="color">' +
    '<span>自选颜色</span></label><output class="theme-hex"></output>' +
    '<button type="button" class="btn ghost" data-reset-accent>使用模式默认色</button></div>' +
    '<p class="theme-color-note detail" role="status"></p></fieldset></div>' +
    '<section class="theme-preview"><div class="theme-section-title"><h2>实时预览</h2><span class="theme-current"></span></div>' +
    '<div class="theme-scene">' + sampleConversation + '</div><div class="display-controls">' +
    [['motion','界面动效'],['transparent','系统透明材质'],['private','进度岛隐私模式']].map(([key,title])=>
      '<label class="check"><input type="checkbox" data-display="'+key+'"'+(prefs[key]?' checked':'')+'>'+title+'</label>').join('')+
    '<p class="detail">当前材质 · '+escape(material || '实色')+'　关闭透明后使用实色底。</p></div>'+readingSettings(prefs)+'</section>' +
    '<div class="theme-actions"><span role="status"></span>' +
    '<button type="button" class="btn ghost" data-do="cancelTheme">取消</button>' +
    '<button type="button" class="btn primary" data-do="saveTheme">保存外观</button></div></form>';
}

// Live state is local to this window. Only an explicit save writes to the shared store.
export function editAppearance(form, readSaved) {
  if (form.dataset.bound) {
    form.dispatchEvent(new Event('refresh-theme'));
    return;
  }
  form.dataset.bound = 'true';
  let { mode, accent, texture } = appearanceDraft(readSaved());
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
  const update = (changed = true) => {
    if (changed) preview = { mode, accent, texture };
    const palette = resolveAppearance({ mode, accent, texture });
    color.value = palette.chosen;
    form.elements.texture.value = texture;
    form.querySelector('.theme-current').textContent = palette.label + (palette.communityId ?
      (palette.scheme === 'dark' ? ' · 深色' : ' · 浅色') : '');
    form.querySelector('.theme-actions [role=status]').textContent =
      JSON.stringify(normalizeAppearance(readSaved())) === JSON.stringify({ mode, accent, texture }) ? '' : '更改尚未保存';
    for (const input of builtInModes) input.checked = input.value === mode;
    for (const button of communityModes) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    for (const button of swatchButtons) button.setAttribute('aria-pressed', String(button.dataset.swatch === palette.chosen));
    form.querySelector('.theme-hex').textContent = palette.chosen.toUpperCase();
    form.querySelector('.theme-color-note').textContent = palette.action === palette.chosen ? '' : '按钮和链接色已调整至易读的对比度。';
    paintAppearance(readSaved());
  };
  function selectMode(next) {
    mode = next;
    texture = defaultTexture(mode);
    if (mode === 'warm') accent = null;
  }
  form.addEventListener('input', event => {
    if (event.target === color) accent = color.value;
    else if (event.target.name === 'builtInMode') selectMode(event.target.value);
    else if (event.target.name === 'texture') texture = event.target.value;
    else return;
    update();
  });
  form.addEventListener('click', event => {
    const button = event.target.closest('button[data-library], button[data-mode], button[data-swatch], button[data-reset-accent]');
    if (!button) return;
    if (button.dataset.library) return setLibrary(button.dataset.library);
    if (button.dataset.mode) selectMode(button.dataset.mode);
    else accent = button.dataset.swatch ?? null;
    update();
  });
  const restore = () => {
    ({ mode, accent, texture } = appearanceDraft(readSaved()));
    setLibrary(appearanceThemes[mode].communityId ? 'community' : 'builtIn');
    update(false);
  };
  form.addEventListener('refresh-theme', restore);
  restore();
}
