import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getContrastRatio } from '@mui/material/styles';
import { appearanceThemes, appearanceVariables, builtInThemes, communityMode, normalizeAppearance,
  resolveAppearance, t3Themes, validateAppearance } from '../src/appearance.mjs';
import { Store } from '../src/store.mjs';

test('old workspaces start in standard mode and saved color data is constrained', () => {
  const standard = { mode: 'standard', accent: null, texture: 'solid' };
  assert.deepEqual(normalizeAppearance(), standard);
  assert.deepEqual(normalizeAppearance({ mode: '__proto__', accent: 'red' }), standard);
  assert.deepEqual(validateAppearance({ mode: 'eye', accent: '#ADDD4A' }),
    { mode: 'eye', accent: '#addd4a', texture: 'solid' });
  assert.throws(() => validateAppearance({ mode: 'unknown', accent: null }), /界面模式/);
  assert.throws(() => validateAppearance({ mode: 'draft', accent: '#fff' }), /HEX/);
});

test('warm paper uses dots by default and both textures survive saving and reopening a workspace', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sciflow-appearance-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root);
  store.update(state => { state.settings.appearance = { mode: 'draft', accent: '#ABCDEF' }; });
  assert.deepEqual(normalizeAppearance(new Store(root).state.settings.appearance),
    { mode: 'draft', accent: '#abcdef', texture: 'solid' });
  const warm = resolveAppearance({ mode: 'warm' });
  assert.equal(warm.label, '暖纸点阵');
  assert.equal(warm.description, '暖米色 · 点阵');
  assert.equal(warm.texture, 'dots');
  assert.deepEqual([warm.wash, warm.canvas, warm.paper, warm.ink, warm.chosen],
    ['#f6ebdc', '#fff7ed', '#fffdf9', '#29221d', '#b75c00']);
  for (const [mode, texture] of [['warm', 'solid'], ['standard', 'dots'], ['warm', 'dots']]) {
    const form = { mode, texture, accent: null };
    store.update(state => { state.settings.appearance = validateAppearance(form); });
    const reopened = new Store(root).state.settings.appearance;
    assert.deepEqual(reopened, form);
    assert.equal(resolveAppearance(reopened).texture, texture);
  }
  for (const texture of ['grid', '', null, false, ['dots'], 'dots;background:red']) {
    const bad = { mode: 'warm', texture, accent: null };
    assert.throws(() => validateAppearance(bad), /纹理/);
    assert.equal(normalizeAppearance(bad).texture, 'dots');
    assert.equal(normalizeAppearance({ ...bad, mode: 'draft' }).texture, 'solid');
  }
});

test('a custom color combines with each mode, preserving contrast and the chosen swatch', () => {
  for (const [mode, theme] of Object.entries(builtInThemes)) {
    const palette = resolveAppearance({ mode });
    assert.equal(palette.chosen, theme.accent);
    if (mode !== 'warm') assert.equal(palette.action, theme.accent);
    for (const accent of ['#ffffff', '#ffff00', '#ff9090', '#0b0f50']) {
      const palette = resolveAppearance({ mode, accent });
      assert.equal(palette.chosen, accent);
      assert.equal(palette.wash, theme.wash);
      assert.ok(getContrastRatio(palette.action, '#ffffff') >= 4.5);
      assert.ok(getContrastRatio(palette.action, theme.wash) >= 4.5);
    }
  }
});

test('dots preserve readable labels and controls on every light and dark canvas', () => {
  for (const mode of Object.keys(appearanceThemes)) {
    assert.equal(normalizeAppearance({ mode }).texture, mode === 'warm' ? 'dots' : 'solid');
    for (const accent of [null, '#ffffff', '#000000', '#ffff00', '#b75c00']) {
      const p = resolveAppearance({ mode, accent, texture: 'dots' });
      const dot = appearanceVariables(p)['--texture-dot'];
      assert.match(dot, /^#[0-9a-f]{6}$/);
      assert.notEqual(dot, p.canvas);
      for (const bg of [dot, p.wash, p.canvas, p.paper, p.overlay, p.tint, p.selection]) {
        for (const fg of [p.ink, p.muted, p.action]) {
          assert.ok(getContrastRatio(fg, bg) >= 4.5, mode + ' ' + fg + ' on ' + bg);
        }
      }
      assert.ok(getContrastRatio(p.actionInk, p.action) >= 4.5);
      assert.ok(getContrastRatio(p.actionInk, p.actionHover) >= 4.5);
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
      assert.deepEqual(validateAppearance({ mode, accent: null }), { mode, accent: null, texture: 'solid' });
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
