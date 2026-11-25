import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, test } from 'node:test';
import { newestJournal } from '../../analyze/analyze.mjs';
import { caption } from '../../analyze/report.mjs';
import { loadConfig } from '../../config/load.mjs';
import { text as ru } from '../../service/texts.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { SESSION, analyzeBuilt, buildRun } from './attribution-support.mjs';
import { ANALYZER, analyzeRun, copyRun, PRICES } from './support.mjs';

const run = promisify(execFile);
const ANALYZED_SERVICE = loadConfig(execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()).service;
const CAPTION = [
  ru('captionHead', { run: '2026-10-16', handed: 2, merged: 1, limits: ru('captionLimits', { five: '18%', week: '3%' }), lead: '63%', unpriced: '' }),
  ru('captionTask5h', { key: 7401, share: 6.8 }),
  ru('captionTask5h', { key: 7402, share: 0 }),
].join('\n');
const UNKNOWN_CAPTION = [
  ru('captionHead', { run: '2026-10-16', handed: 2, merged: 1, limits: ru('captionLimitsUnknown'), lead: '63%', unpriced: '' }),
  ru('captionTaskRun', { key: 7401, share: 38 }),
  ru('captionTaskRun', { key: 7402, share: 0 }),
].join('\n');

let service;

beforeEach(async () => {
  service = await fakeService();
});

afterEach(() => service.close());

async function send(options) {
  const { journal, projects } = copyRun('basic', options);
  const env = { ...process.env, [ANALYZED_SERVICE.urlVariable]: service.url, [ANALYZED_SERVICE.tokenVariable]: service.token };
  const { stdout } = await run(process.execPath, [ANALYZER, journal, '--send', '--prices', PRICES, '--projects', projects], { env });
  return { printed: JSON.parse(stdout), journal };
}

test('TC-run-journal-05 the report goes to the service as one multipart request with the caption and stays on disk', async () => {
  const { printed } = await send();

  assert.equal(printed.sent, true);
  assert.equal(service.state.reports.length, 1);
  const [report] = service.state.reports;
  assert.equal(report.caption, CAPTION);
  assert.doesNotMatch(report.caption, /\$/);
  assert.equal(report.content.toString('utf8'), readFileSync(printed.html, 'utf8'));
  assert.equal(report.name, 'run-2026-10-16-1405.report.html');
  assert.equal(report.fields.run, '2026-10-16');
  assert.equal(report.fields.handed, '2');
  assert.equal(report.fields.merged, '1');
  assert.equal(report.fields.limit_5h, '18');
  assert.equal(report.fields.limit_7d, '3');
  assert.equal(report.fields.lead_share, '0.625');
  assert.equal('cost_usd' in report.fields, false);
  assert.equal(existsSync(printed.html), true);
});

test('TC-run-journal-05 with no limits events the caption says limits unknown and the tasks read as shares of the run', async () => {
  const { printed } = await send({ withoutLimits: true });

  const [report] = service.state.reports;
  assert.equal(printed.sent, true);
  assert.equal(report.caption, UNKNOWN_CAPTION);
  assert.equal(report.fields.limit_5h, undefined);
  assert.equal(report.fields.limit_7d, undefined);
});

test('TC-run-journal-05 a run of 80 tasks keeps the caption within 1024 characters, largest first, ending with and N more', () => {
  const tasks = Object.fromEntries(Array.from({ length: 80 }, (_, index) => [String(7000 + index), { share5h: index / 10, runShare: index / 3160, rounds: 1, agents: 1 }]));
  const text = caption({ run: '2026-10-16', handed: 80, merged: 80, limit5h: 79, limit7d: 5, leadShare: 0.3, unpriced: [], tasks });
  const lines = text.split('\n');

  assert.ok(text.length <= 1024);
  assert.equal(lines[1], ru('captionTask5h', { key: 7079, share: 7.9 }));
  assert.equal(lines[2], ru('captionTask5h', { key: 7078, share: 7.8 }));
  const left = Number(lines.at(-1).match(/\d+/)[0]);
  assert.equal(lines.at(-1), ru('captionMore', { count: left }));
  assert.equal(lines.length - 2, 80 - left);
});

test('TC-run-journal-05 the caption marks a run with an unpriced model', () => {
  const text = caption({ run: '2026-10-16', handed: 1, merged: 1, limit5h: 10, limit7d: null, leadShare: 0.5, unpriced: ['claude-unknown-9'], tasks: {} });

  assert.equal(text, ru('captionHead', { run: '2026-10-16', handed: 1, merged: 1, limits: ru('captionLimits', { five: '10%', week: ru('captionUnknownValue') }), lead: '50%', unpriced: ru('captionUnpriced') }));
});

test('TC-run-journal-05 when the service answers 502 the step prints ok false and retry true and the report stays', async () => {
  service.state.refused.add('report');

  const { printed } = await send();

  assert.equal(printed.ok, false);
  assert.equal(printed.retry, true);
  assert.equal(existsSync(printed.html), true);
});

test('with no journal argument the analyzer takes the newest journal of the autopilot folder', () => {
  const common = mkdtempSync(join(tmpdir(), 'autopilot-common-'));
  mkdirSync(join(common, 'autopilot'));
  for (const name of ['run-2026-10-15-0900.md', 'run-2026-10-16-1405.md', 'run-2026-10-16-1405.events.jsonl', 'run-2026-10-14-0800.md']) writeFileSync(join(common, 'autopilot', name), '');

  assert.equal(newestJournal(common), join(common, 'autopilot', 'run-2026-10-16-1405.md'));
  assert.equal(newestJournal(join(common, 'nothing')), undefined);
});

const limits = (five) => ({ event: 'limits', used: { '5h': five, '7d': 1 }, resets: { '5h': 1000, '7d': 5000 } });
const worker = (id, role, rest = {}) => ({ id, role, prompt: 'Issue 7601: do the work.', folders: { 'd:/programming/main': 1 }, ...rest });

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

const weekCaption = (shares) => [
  ru('captionHead', { run: '2026-10-16', handed: 2, merged: 1, limits: ru('captionLimitsWeek', { week: '3%' }), lead: '63%', unpriced: '' }),
  ...shares.map(([key, share]) => ru('captionTask7d', { key, share })),
].join('\n');

test('TC-optional-five-hour-window-02 a run with only the week names the week in its caption and gives each task its share of the week', async () => {
  const { printed } = await send({ weekOnly: true });

  const [report] = service.state.reports;
  assert.equal(printed.sent, true);
  assert.equal(report.caption, weekCaption([[7401, 1.1], [7402, 0]]));
  assert.equal(report.fields.limit_5h, undefined);
  assert.equal(report.fields.limit_7d, '3');
});

test('TC-optional-five-hour-window-03 a run with 5-hour figures whose latest sample has none reads as a run with only the week', async () => {
  await send({ latestWeekOnly: true });

  const [report] = service.state.reports;
  assert.equal(report.caption, weekCaption([[7401, 1.1], [7402, 0]]));
  assert.equal(report.fields.limit_5h, undefined);
  assert.equal(report.fields.limit_7d, '3');
});

test('TC-optional-five-hour-window-03 a run with 5-hour figures whose latest sample has none keeps them in its tables', () => {
  const { md, metrics } = analyzeRun('basic', { latestWeekOnly: true });

  assert.equal(metrics.limit5h, 18);
  assert.match(md, /5-hour limit used by the run: 18%/);
  assert.equal(md.includes('Share of 5h limit'), true);
});

test('TC-optional-five-hour-window-03 a run whose latest sample has the 5-hour figure keeps its caption and its post', async () => {
  await send();

  const [report] = service.state.reports;
  assert.equal(report.caption, CAPTION);
  assert.equal(report.fields.limit_5h, '18');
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
