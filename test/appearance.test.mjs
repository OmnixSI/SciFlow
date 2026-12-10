import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getContrastRatio } from '@mui/material/styles';
import { builtInThemes, communityMode, normalizeAppearance, resolveAppearance, t3Themes, validateAppearance } from '../src/appearance.mjs';

test('old workspaces start in standard mode and saved color data is constrained', () => {
  assert.deepEqual(normalizeAppearance(), { mode: 'standard', accent: null });
  assert.deepEqual(normalizeAppearance({ mode: '__proto__', accent: 'red' }), { mode: 'standard', accent: null });
  assert.deepEqual(validateAppearance({ mode: 'eye', accent: '#ADDD4A' }), { mode: 'eye', accent: '#addd4a' });
  assert.throws(() => validateAppearance({ mode: 'unknown', accent: null }), /界面模式/);
  assert.throws(() => validateAppearance({ mode: 'draft', accent: '#fff' }), /HEX/);
});

test('a custom color combines with each mode, preserving contrast and the chosen swatch', () => {
  for (const [mode, theme] of Object.entries(builtInThemes)) {
    assert.equal(resolveAppearance({ mode }).action, theme.accent);
    for (const accent of ['#ffffff', '#ffff00', '#ff9090', '#0b0f50']) {
      const palette = resolveAppearance({ mode, accent });
      assert.equal(palette.chosen, accent);
      assert.equal(palette.wash, theme.wash);
      assert.ok(getContrastRatio(palette.action, '#ffffff') >= 4.5);
      assert.ok(getContrastRatio(palette.action, theme.wash) >= 4.5);
    }
  }
});

test('T3 Themes preserves the ranked families and registers every available light and dark variant', () => {
  assert.equal(t3Themes.length, 20);
  assert.equal(new Set(t3Themes.map(theme => theme.id)).size, 20);
  assert.equal(t3Themes.reduce((count, theme) => count + Object.keys(theme.variants).length, 0), 35);
  assert.ok(t3Themes.every((theme, index) => index === 0 || theme.likes <= t3Themes[index - 1].likes));
  assert.throws(() => validateAppearance({ mode: communityMode('snow', 'light'), accent: null }), /界面模式/);
  for (const theme of t3Themes) {
    for (const [scheme, colors] of Object.entries(theme.variants)) {
      const mode = communityMode(theme.id, scheme);
      assert.deepEqual(validateAppearance({ mode, accent: null }), { mode, accent: null });
      for (const accent of [null, '#ffffff', '#000000', '#ffff00']) {
        const palette = resolveAppearance({ mode, accent });
        const label = theme.label + ' · ' + scheme + ' · ' + accent;
        assert.equal(palette.scheme, scheme);
        assert.equal(palette.wash, colors.wash);
        assert.equal(palette.canvas, colors.canvas);
        assert.equal(palette.paper, colors.paper);
        assert.equal(palette.chosen, accent ?? colors.accent);
        for (const background of [palette.wash, palette.canvas, palette.paper, palette.overlay, palette.tint, palette.selection]) {
          assert.ok(getContrastRatio(palette.ink, background) >= 4.5, label + ' text');
          assert.ok(getContrastRatio(palette.muted, background) >= 4.5, label + ' secondary text');
          assert.ok(getContrastRatio(palette.action, background) >= 4.5, label + ' action');
        }
        assert.ok(getContrastRatio(palette.actionInk, palette.action) >= 4.5, label + ' button text');
        assert.ok(getContrastRatio(palette.actionInk, palette.actionHover) >= 4.5, label + ' hover text');
      }
    }
  }
});
