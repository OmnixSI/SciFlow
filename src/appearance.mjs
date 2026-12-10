export const appearanceThemes = {
  standard: { label: '标准', description: '清浅冷灰', wash: '#edf0f5', paper: '#fbfcfe',
    ink: '#252b3a', muted: '#565f73', line: '#dce1ea', accent: '#5054b8' },
  eye: { label: '护眼', description: '浅绿底色', wash: '#e3eee4', paper: '#f3f8ee',
    ink: '#25362d', muted: '#4c6355', line: '#cedfd0', accent: '#36644d' },
  draft: { label: '草稿', description: '米黄底色', wash: '#f2e9d8', paper: '#fcf6e9',
    ink: '#372e24', muted: '#685b4a', line: '#e4d7c0', accent: '#845a32' },
};

function isHex(value) {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

export function normalizeAppearance(value) {
  const mode = typeof value?.mode === 'string' && Object.hasOwn(appearanceThemes, value.mode)
    ? value.mode : 'standard';
  return { mode, accent: isHex(value?.accent) ? value.accent.toLowerCase() : null };
}

export function validateAppearance(value) {
  if (typeof value?.mode !== 'string' || !Object.hasOwn(appearanceThemes, value.mode)) {
    throw new Error('请选择可用的界面模式。');
  }
  if (value.accent !== null && !isHex(value.accent)) throw new Error('主题色须为六位 HEX 颜色。');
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

function shade(hex, scale) {
  return '#' + channels(hex).map(channel => Math.round(channel * scale).toString(16).padStart(2, '0')).join('');
}

export function resolveAppearance(value) {
  const { mode, accent } = normalizeAppearance(value);
  const surface = appearanceThemes[mode];
  const chosen = accent ?? surface.accent;
  // Keep accent text legible on the deepest surface and white text legible on the accent.
  const maxLuminance = (luminance(surface.wash) + 0.05) / 4.65 - 0.05;
  let action = chosen;
  if (luminance(chosen) > maxLuminance) {
    let low = 0;
    let high = 1;
    for (let step = 0; step < 8; step++) {
      const mid = (low + high) / 2;
      if (luminance(shade(chosen, mid)) <= maxLuminance) low = mid;
      else high = mid;
    }
    action = shade(chosen, low);
  }
  return { ...surface, mode, chosen, action, actionHover: shade(action, 0.86) };
}
