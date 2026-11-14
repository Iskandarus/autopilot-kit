import { HOME, TEMP } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { projectFolder } from '../../analyze/analyze.mjs';
import { projectName } from '../../analyze/read/folders.mjs';
import { text as ru } from '../../service/texts.mjs';
import { analyzeRun } from './support.mjs';

test('TC-run-journal-03 the metrics of a run hold limit shares, tokens and the API-equivalent cost, and the HTML report is one self-contained file', () => {
  const { metrics, html, md, files } = analyzeRun('basic');

  assert.equal(metrics.totalCost, 0.112);
  assert.equal(metrics.leadCost, 0.07);
  assert.equal(metrics.leadShare, 0.625);
  assert.equal(metrics.tasks['7401'].cost, 0.042);
  assert.equal(metrics.tasks['7401'].rounds, 1);
  assert.deepEqual([metrics.roles.lead.cost, metrics.roles.flutter.cost], [0.07, 0.042]);
  assert.deepEqual([metrics.models['claude-opus-5-5'].cost, metrics.models['claude-sonnet-5-5'].cost], [0.07, 0.042]);
  assert.equal(metrics.limit5h, 18);
  assert.equal(metrics.limit7d, 3);
  assert.equal(metrics.tasks['7401'].share5h, 6.8);
  assert.equal(metrics.roles.lead.share5h, 11.3);
  assert.equal(metrics.tasks['7402'].share5h, 0);
  assert.deepEqual(metrics.tasks['7401'].tokens, { input: 2000, output: 1000, cacheWrite: 4000, cacheRead: 20000, total: 27000 });
  assert.equal(metrics.roles.lead.tokens.total, 13500);
  assert.equal(metrics.models['claude-sonnet-5-5'].tokens.cacheRead, 20000);
  assert.equal(metrics.interruptions, 0);
  assert.equal(metrics.cacheHits.lead, 0.769);
  assert.equal(JSON.parse(readFileSync(files.metrics, 'utf8')).totalCost, 0.112);
  assert.doesNotMatch(html, /<link|<script src|url\(http/);
  assert.doesNotMatch(html, /(?:src|href)\s*=\s*["']?[^"'>\s]*http/);
  assert.match(html, /<style>/);
  assert.ok(html.includes(ru('reportColCost')));
  assert.match(md, /API-equivalent cost \(comparison only, not the subscription price\): \$0\.1120/);
  assert.match(md, /5-hour limit used by the run: 18%/);
});

test('TC-run-journal-04 a repeated message counts once, a cut line is skipped, an unpriced model has no cost, a suffix folds and a reset adds its whole value', () => {
  const { metrics, html } = analyzeRun('edge');

  assert.equal(metrics.leadCost, 0.09);
  assert.equal(metrics.totalCost, 0.132);
  assert.equal(metrics.skippedLines, 1);
  assert.equal(metrics.interruptions, 1);
  assert.deepEqual(metrics.unpriced, ['claude-unknown-9']);
  assert.equal(metrics.models['claude-unknown-9'].cost, null);
  assert.equal(metrics.models['claude-unknown-9'].tokens.total, 150);
  assert.equal(metrics.models['claude-opus-5-5'].cost, 0.09);
  assert.equal(metrics.models['claude-opus-5-5'].tokens.cacheWrite, 3000);
  assert.equal(Object.keys(metrics.models).some((model) => model.includes('[')), false);
  assert.equal(metrics.tasks.unassigned.cost, null);
  assert.equal(metrics.tasks['7401'].cost, 0.042);
  assert.equal(metrics.limit5h, 5);
  assert.equal(metrics.limit7d, 3);
  assert.ok(html.includes(ru('reportNoteUnpriced', { models: 'claude-unknown-9' })));
});

test('TC-run-journal-04 with no limits events the limits are unknown and the shares are shares of the run', () => {
  const { metrics, md } = analyzeRun('basic', { withoutLimits: true });

  assert.equal(metrics.limit5h, null);
  assert.equal(metrics.limit7d, null);
  assert.equal(metrics.tasks['7401'].share5h, null);
  assert.equal(metrics.tasks['7401'].runShare, 0.375);
  assert.match(md, /Limits unknown/);
});

test('the project folder name turns every character that is not a letter or a digit into a hyphen, and the analyzer finds the folder by it', () => {
  assert.equal(projectName('D:\\Ex\\scenario_alt'), 'D--Ex-scenario-alt');
  assert.equal(projectName('D:\\Telegram Downloads\\a.b'), 'D--Telegram-Downloads-a-b');
  const main = join(TEMP, 'my repo_x.y', 'main');
  const folder = join(HOME, '.claude', 'projects', projectName(main).toLowerCase());
  mkdirSync(folder, { recursive: true });

  assert.equal(projectFolder(join(main, '.git', 'autopilot', 'run-2026-10-18-1100.md')), folder);
});
