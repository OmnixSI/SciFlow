import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getContrastRatio } from '@mui/material/styles';
import { appearanceThemes, normalizeAppearance, resolveAppearance, validateAppearance } from '../src/appearance.mjs';

test('old workspaces start in standard mode and saved color data is constrained', () => {
  assert.deepEqual(normalizeAppearance(), { mode: 'standard', accent: null });
  assert.deepEqual(normalizeAppearance({ mode: '__proto__', accent: 'red' }), { mode: 'standard', accent: null });
  assert.deepEqual(validateAppearance({ mode: 'eye', accent: '#ADDD4A' }), { mode: 'eye', accent: '#addd4a' });
  assert.throws(() => validateAppearance({ mode: 'unknown', accent: null }), /界面模式/);
  assert.throws(() => validateAppearance({ mode: 'draft', accent: '#fff' }), /HEX/);
});

test('a custom color combines with each mode, preserving contrast and the chosen swatch', () => {
  for (const [mode, theme] of Object.entries(appearanceThemes)) {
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
