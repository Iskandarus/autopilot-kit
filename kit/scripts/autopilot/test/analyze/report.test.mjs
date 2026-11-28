import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { newestJournal } from '../../analyze/analyze.mjs';
import { text as ru } from '../../service/texts.mjs';
import { SESSION, analyzeBuilt, buildRun } from './attribution-support.mjs';
import { analyzeRun } from './support.mjs';

test('with no journal argument the analyzer takes the newest journal of the autopilot folder', () => {
  const common = mkdtempSync(join(tmpdir(), 'autopilot-common-'));
  mkdirSync(join(common, 'autopilot'));
  for (const name of ['run-2026-10-15-0900.md', 'run-2026-10-16-1405.md', 'run-2026-10-16-1405.events.jsonl', 'run-2026-10-14-0800.md']) writeFileSync(join(common, 'autopilot', name), '');

  assert.equal(newestJournal(common), join(common, 'autopilot', 'run-2026-10-16-1405.md'));
  assert.equal(newestJournal(join(common, 'nothing')), undefined);
});

const limits = (five) => ({ event: 'limits', used: { '5h': five, '7d': 1 }, resets: { '5h': 1000, '7d': 5000 } });
const worker = (id, role, rest = {}) => ({ id, role, prompt: 'Issue 7601: do the work.', folders: { 'C:/work/main': 1 }, ...rest });

test('TC-roles-only-01 the report lists a general-purpose agent with its task, description and shares', () => {
  const run = buildRun({
    events: [limits(10), limits(30)],
    agents: [worker('g1', 'general-purpose', { description: 'Survey the relay tests' }), worker('o1', 'ops')],
  });

  const { metrics, md, html } = analyzeBuilt(run);

  assert.deepEqual(metrics.generalAgents, [{ id: 'g1', task: '7601', description: 'Survey the relay tests', share5h: 10, share7d: 0, runShare: 0.5 }]);
  assert.match(md, /## General-purpose agents\n\n\| Agent \| Task \| Description \| Share of 5h limit \| Share of week limit \| Share of run \|\n.*\n\| g1 \| 7601 \| Survey the relay tests \| 10% \| 0% \| 50% \|/);
  assert.match(md, /^- General-purpose agents: 1$/m);
  assert.match(html, new RegExp(`<summary>${ru('reportTableGeneral')}</summary>.*<tr><td>g1<\/td><td>7601<\/td><td>Survey the relay tests<\/td><td>10%<\/td><td>0%<\/td><td>50%<\/td><\/tr>`));
  assert.match(html, new RegExp(`<dt>${ru('reportFactGeneral')}</dt><dd>1</dd>`));
});

test('TC-roles-only-02 a run of project roles only has no general-purpose table and counts none', () => {
  const run = buildRun({ events: [limits(10), limits(30)], agents: [worker('o1', 'ops'), worker('r1', 'reviewer')] });

  const { metrics, md, html } = analyzeBuilt(run);

  assert.deepEqual(metrics.generalAgents, []);
  assert.doesNotMatch(md, /## General-purpose agents/);
  assert.doesNotMatch(html, new RegExp(`<summary>${ru('reportTableGeneral')}</summary>`));
  assert.match(md, /^- General-purpose agents: 0$/m);
  assert.match(html, new RegExp(`<dt>${ru('reportFactGeneral')}</dt><dd>0</dd>`));
});

test('TC-roles-only-03 a kept general-purpose agent with no description is described by the first line of its prompt, cut to 100 characters', () => {
  const line = `Issue 7601: the analyzer author. ${'x'.repeat(120)}`;
  const record = { id: 'k1', role: 'general-purpose', messages: [], interruptions: 0, skippedLines: 0, firstPrompt: `\n${line}\nRead the brief.` };
  const run = buildRun({ kept: { [SESSION]: [record] } });

  const { metrics } = analyzeBuilt(run);

  assert.equal(metrics.generalAgents.length, 1);
  assert.equal(metrics.generalAgents[0].description, line.slice(0, 100));
  assert.equal(metrics.generalAgents[0].description.length, 100);
});

test('TC-optional-five-hour-window-03 a run with 5-hour figures whose latest sample has none keeps them in its tables', () => {
  const { md, metrics } = analyzeRun('basic', { latestWeekOnly: true });

  assert.equal(metrics.limit5h, 18);
  assert.match(md, /5-hour limit used by the run: 18%/);
  assert.equal(md.includes('Share of 5h limit'), true);
});

const FIVE_HOUR_HEADS = ['Share of 5h limit', 'Lead share of 5h limit per task handed'];
const FIVE_HOUR_WORDS = [ru('reportColShare5h'), ru('reportColLeadShare5h')];

test('TC-optional-five-hour-window-05 the reports of a run with only the week have no 5-hour fact or column', () => {
  const { md, html } = analyzeRun('basic', { weekOnly: true });

  assert.doesNotMatch(md, /5-hour limit/);
  for (const head of FIVE_HOUR_HEADS) assert.equal(md.includes(head), false, head);
  for (const word of FIVE_HOUR_WORDS) assert.equal(html.includes(word), false, word);
  assert.match(md, /Weekly limit used by the run: 3%/);
  assert.match(md, /\| Task \| Share of week limit \| Share of run \|/);
  assert.match(md, /\| 7401 \| 1\.1% \| 38% \|/);
});

for (const [name, options] of [['both windows', {}], ['no limits', { withoutLimits: true }]]) {
  test(`TC-optional-five-hour-window-05 the reports of a run with ${name} keep the 5-hour fact and columns`, () => {
    const { md, html } = analyzeRun('basic', options);

    assert.match(md, /5-hour limit used by the run/);
    for (const head of FIVE_HOUR_HEADS) assert.equal(md.includes(head), true, head);
    for (const word of FIVE_HOUR_WORDS) assert.equal(html.includes(word), true, word);
  });
}
