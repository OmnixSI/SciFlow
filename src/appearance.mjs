import catalog from './t3-themes.json' with { type: 'json' };

export const builtInThemes = {
  standard: { label: '标准', description: '清浅冷灰', wash: '#edf0f5', paper: '#fbfcfe',
    ink: '#252b3a', muted: '#565f73', line: '#dce1ea', accent: '#5054b8' },
  eye: { label: '护眼', description: '浅绿底色', wash: '#e3eee4', paper: '#f3f8ee',
    ink: '#25362d', muted: '#4c6355', line: '#cedfd0', accent: '#36644d' },
  draft: { label: '草稿', description: '米黄底色', wash: '#f2e9d8', paper: '#fcf6e9',
    ink: '#372e24', muted: '#685b4a', line: '#e4d7c0', accent: '#845a32' },
  warm: { label: '暖纸点阵', description: '暖米色 · 点阵', wash: '#f6ebdc', canvas: '#fff7ed', paper: '#fffdf9',
    ink: '#29221d', muted: '#695b50', line: '#e5d5c3', accent: '#b75c00' },
};

export const t3Themes = catalog.themes;

export function communityMode(id, scheme) {
  return 't3/' + id + '/' + scheme;
}

export const appearanceThemes = {
  ...builtInThemes,
  ...Object.fromEntries(t3Themes.flatMap(theme => Object.entries(theme.variants).map(([scheme, colors]) => [
    communityMode(theme.id, scheme),
    { ...colors, label: theme.label, scheme, communityId: theme.id },
  ]))),
};

function isHex(value) {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

export function defaultTexture(mode) {
  return mode === 'warm' ? 'dots' : 'solid';
}

function isTexture(value) {
  return value === 'dots' || value === 'solid';
}

export function normalizeAppearance(value) {
  const mode = typeof value?.mode === 'string' && Object.hasOwn(appearanceThemes, value.mode)
    ? value.mode : 'standard';
  const texture = isTexture(value?.texture) ? value.texture : defaultTexture(mode);
  return { mode, accent: isHex(value?.accent) ? value.accent.toLowerCase() : null, texture };
}

export function validateAppearance(value) {
  if (typeof value?.mode !== 'string' || !Object.hasOwn(appearanceThemes, value.mode)) {
    throw new Error('请选择可用的界面模式。');
  }
  if (value.accent !== null && !isHex(value.accent)) throw new Error('主题色须为六位 HEX 颜色。');
  if (value.texture !== undefined && !isTexture(value.texture)) throw new Error('背景纹理请选择点阵或纯色。');
  return normalizeAppearance(value);
}

function channels(hex) {
  return [1, 3, 5].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16));
}

function luminance(hex) {
  const values = channels(hex).map(channel => {
    const scaled = channel / 255;
    return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  });
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}

function mix(color, target, amount) {
  const end = channels(target);
  return '#' + channels(color).map((start, i) =>
    Math.round(start + (end[i] - start) * amount).toString(16).padStart(2, '0')).join('');
}

function readable(color, backgrounds, target, minimum = 4.65) {
  const lightLevels = backgrounds.map(luminance);
  const hasContrast = candidate => {
    const level = luminance(candidate);
    return lightLevels.every(bg => (Math.max(level, bg) + 0.05) / (Math.min(level, bg) + 0.05) >= minimum);
  };
  if (hasContrast(color)) return color;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 8; step++) {
    const mid = (low + high) / 2;
    if (hasContrast(mix(color, target, mid))) high = mid;
    else low = mid;
  }
  return mix(color, target, high);
}

export function resolveAppearance(value) {
  const { mode, accent, texture } = normalizeAppearance(value);
  const surface = appearanceThemes[mode];
  const scheme = surface.scheme ?? 'light';
  const pole = scheme === 'dark' ? '#ffffff' : '#000000';
  const reversePole = scheme === 'dark' ? '#000000' : '#ffffff';
  const chosen = accent ?? surface.accent;
  // Some palettes have a strongly colored overlay or selection. Keep those surfaces readable.
  const canvas = surface.canvas ?? mix(surface.wash, surface.paper, 0.58);
  const overlay = readable(surface.overlay ?? surface.paper, [pole], surface.paper, 4.8);
  const backgrounds = [surface.wash, canvas, surface.paper, overlay];
  // A glyph can land on a dot. Check that background too, including on dark canvases.
  const dot = readable(mix(canvas, pole, 0.12), [pole], canvas, 4.8);
  if (texture === 'dots') backgrounds.push(dot);
  const action = readable(chosen, backgrounds, pole);
  const actionHover = mix(action, pole, 0.14);
  const tintBase = accent ? null : surface.tint;
  const selectionBase = accent ? null : surface.selection;
  const tint = readable(tintBase ?? mix(surface.paper, action, 0.09), [action], surface.paper);
  const selection = readable(selectionBase ?? tint, [action], surface.wash);
  const readableSurfaces = [...backgrounds, tint, selection];
  return {
    ...surface, mode, scheme, chosen, canvas, overlay, tint, selection, texture, dot,
    ink: readable(surface.ink, readableSurfaces, pole),
    muted: readable(surface.muted, readableSurfaces, pole),
    action, actionHover,
    actionInk: readable(surface.accentText ?? reversePole, [action, actionHover], reversePole),
  };
}

export function appearanceVariables(palette) {
  return {
    '--mui-palette-background-default': palette.wash,
    '--mui-palette-background-paper': palette.paper,
    '--mui-palette-text-primary': palette.ink,
    '--mui-palette-text-secondary': palette.muted,
    '--mui-palette-divider': palette.line,
    '--mui-palette-primary-main': palette.action,
    '--mui-palette-primary-dark': palette.actionHover,
    '--mui-palette-primary-contrastText': palette.actionInk,
    '--canvas': palette.canvas,
    '--texture-dot': palette.dot,
    '--overlay': palette.overlay,
    '--tint': palette.tint,
    '--selection': palette.selection,
  };
}
