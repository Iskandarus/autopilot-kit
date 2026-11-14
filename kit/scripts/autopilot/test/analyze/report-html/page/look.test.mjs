import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { caption, markdownReport } from '../../../../analyze/report.mjs';
import { text as ru } from '../../../../service/texts.mjs';
import { build, fixture } from '../support.mjs';

const MARKDOWN_HASH = '9fdf20ec4a538ae42f1f09ba4404eafd0d972c772439f2c97221a7bb49af60fa';
const CAPTION = [
  ru('captionHead', { run: '2026-10-18', handed: 2, merged: 1, limits: ru('captionLimits', { five: '44%', week: '82%' }), lead: '31%', unpriced: ru('captionUnpriced') }),
  ...[[7401, 20], [7402, 12], [7403, 0], [7404, 0]].map(([key, share]) => ru('captionTask5h', { key, share })),
].join('\n');
const SERIES = ['--s1', '--s2', '--s3', '--s4'];
const DOTS = ['--ok', '--caution', '--bad', '--idle'];
const TEXT_PAIRS = [
  ['--text', '--bg'], ['--text', '--card'], ['--muted', '--bg'], ['--muted', '--card'], ['--warn', '--card'], ['--warn', '--bg'],
  ['--link', '--bg'], ['--link', '--card'], ['--link', '--sel'], ['--text', '--sel'], ['--muted', '--sel'], ['--text', '--chip'], ['--chipontext', '--chipon'],
];
const OLD_LABELS = ['Handed to the owner', 'Merged', 'Questions to the owner', '5-hour limit', 'Weekly limit', 'Lead share', 'Interruptions', 'Cache hits', 'Skipped lines', 'Unpriced models', 'Lead wake-ups'];
const MIN_TEXT = 4.5;
const MIN_GRAPHIC = 3;

const css = (html) => html.match(/<style>([\s\S]*?)<\/style>/)[1];
const variables = (block) => Object.fromEntries([...block.matchAll(/(--[a-z0-9]+):(#[0-9a-f]{6})/g)].map((match) => [match[1], match[2]]));

function themes(html) {
  const sheet = css(html);
  const dark = sheet.match(/@media \(prefers-color-scheme: dark\)\{:root\{([^}]*)\}\}/)[1];
  return { light: variables(sheet.slice(0, sheet.indexOf('@media'))), dark: variables(dark) };
}

function luminance(hex) {
  const channel = (offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(first, second) {
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

test('TC-run-report-glance-12 the dark theme redefines every colour variable', () => {
  const { light, dark } = themes(build());

  assert.ok(Object.keys(light).length >= 18);
  assert.deepEqual(Object.keys(dark).sort(), Object.keys(light).sort());
  assert.notDeepEqual(dark, light);
});

test('TC-run-report-glance-12 every text and ground pair reads at 4.5:1 in both themes', () => {
  const { light, dark } = themes(build());

  for (const [name, theme] of [['light', light], ['dark', dark]]) {
    for (const [text, ground] of TEXT_PAIRS) {
      assert.ok(contrast(theme[text], theme[ground]) >= MIN_TEXT, `${name} ${text} on ${ground}: ${contrast(theme[text], theme[ground]).toFixed(2)}`);
    }
  }
});

test('TC-run-report-glance-12 the series differ pairwise and the dots stand out from the card in both themes', () => {
  const { light, dark } = themes(build());

  for (const theme of [light, dark]) {
    const colours = SERIES.map((name) => theme[name]);
    assert.equal(new Set(colours).size, SERIES.length);
    for (const colour of [...colours, ...DOTS.map((name) => theme[name])]) assert.ok(contrast(colour, theme['--card']) >= MIN_GRAPHIC, colour);
    for (const colour of DOTS.map((name) => theme[name])) assert.ok(contrast(colour, theme['--sel']) >= MIN_GRAPHIC, colour);
  }
});

test('TC-run-report-glance-12 the page respects reduced motion and focus, is Russian, and keeps to 360px', () => {
  const html = build();
  const sheet = css(html);

  assert.ok(sheet.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(sheet.includes(':focus-visible'));
  assert.match(html, /<html lang="ru">/);
  assert.ok(html.includes('<meta name="viewport" content="width=device-width,initial-scale=1">'));
  for (const [, width] of sheet.matchAll(/width:(\d+)px/g)) assert.ok(Number(width) <= 360, width);
  for (const label of OLD_LABELS) assert.equal(html.includes(label), false, label);
  assert.match(sheet, /min-height:44px/);
});

test('TC-run-report-glance-12 the Markdown report and the caption are as they were before the HTML report changed', () => {
  const metrics = fixture();

  assert.equal(createHash('sha256').update(markdownReport(metrics)).digest('hex'), MARKDOWN_HASH);
  assert.equal(caption(metrics), CAPTION);
});
