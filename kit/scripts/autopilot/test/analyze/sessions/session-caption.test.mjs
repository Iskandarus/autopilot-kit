import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../../../analyze/analyze.mjs';
import { caption } from '../../../analyze/report.mjs';
import { sessionLines } from '../../../analyze/sessions/caption.mjs';
import { connect } from '../../../service/api.mjs';
import { text as ru } from '../../../service/texts.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { buildRun } from '../attribution-support.mjs';
import { copyRun, PRICES } from '../support.mjs';

const RUN = '2026-10-20';
const RESETS = { '5h': 1761000000, '7d': 1761500000 };
const at = (clock, event, data = {}) => ({ ts: `2026-10-20T${clock}.000Z`, event, ...data });
const limits = (clock, five, week) => at(clock, 'limits', { used: { '5h': five, '7d': week }, resets: RESETS });
const start = (clock, session) => at(clock, 'session_start', { session });
const IDLE_REASONS = [['nothing_left', 'captionSessionIdleNothingLeft'], ['stopped', 'captionSessionIdleStopped']];

const working = [
  start('10:00:00', 'S1'),
  limits('10:00:01', 10, 40),
  at('10:05:00', 'begin', { issue: 7001, branch: 'a/b', worktree: 'w1' }),
  at('10:30:00', 'merged', { issue: 7001, pr: 1 }),
  at('10:40:00', 'merged', { issue: 7002, pr: 2 }),
  limits('10:59:00', 16, 41),
  at('10:59:30', 'handoff', { reason: 'batch', handedOver: 3, shift: [7001, 7002, 7003] }),
  start('12:00:00', 'S2'),
  limits('12:00:01', 17, 42),
  at('12:10:00', 'merged', { issue: 7009, pr: 9 }),
  limits('12:30:00', 60, 70),
  at('12:31:00', 'handoff', { reason: 'stopped', handedOver: 9 }),
];

let service;

beforeEach(async () => {
  service = await fakeService();
});

afterEach(() => service.close());

async function sentCaption(events, session) {
  const run = buildRun({ events });
  const argv = [run.journal, '--send', '--prices', PRICES, '--projects', run.projects, ...(session ? ['--session', session] : [])];
  const result = await main(argv, { service: connect({ url: service.url, token: service.token }) });
  assert.equal(result.sent, true);
  return { lines: service.state.reports.at(-1).caption.split('\n'), metrics: JSON.parse(readFileSync(result.metrics, 'utf8')) };
}

function runHead(metrics) {
  const known = (value) => (value === null ? ru('captionUnknownValue') : `${value}%`);
  const limitsText = metrics.limit5h === null && metrics.limit7d === null ? ru('captionLimitsUnknown') : ru('captionLimits', { five: known(metrics.limit5h), week: known(metrics.limit7d) });
  const lead = metrics.leadShare === null ? 'n/a' : `${Math.round(metrics.leadShare * 100)}%`;
  return ru('captionRunHead', { run: RUN, handed: metrics.handed, merged: metrics.merged, limits: limitsText, lead, unpriced: '' });
}

test('TC-session-report-caption-01 the caption sent for S1 opens with its reason, handed, merged and limit rise, then the totals of the run since its start', async () => {
  const { lines, metrics } = await sentCaption(working, 'S1');

  assert.equal(lines[0], ru('captionSession', { session: 'S1', reason: ru('captionReasonBatch'), handed: 3, merged: 2, five: '+6%', week: '+1%' }));
  assert.equal(lines[1], runHead(metrics));
  assert.match(lines[1], new RegExp(RUN));
  assert.equal(metrics.merged, 3);
  const withoutS2 = await sentCaption(working.slice(0, 7), 'S1');
  assert.equal(withoutS2.lines[0], lines[0]);
});

test('TC-session-report-caption-01 a limit with a single sample in the span is shown as unknown', () => {
  const lines = sessionLines([start('10:00:00', 'S1'), limits('10:00:01', 10, 40), at('10:10:00', 'handoff', { reason: 'batch', handedOver: 1 })], 'S1');

  assert.deepEqual(lines, [ru('captionSession', { session: 'S1', reason: ru('captionReasonBatch'), handed: 1, merged: 0, five: ru('captionUnknownValue'), week: ru('captionUnknownValue') })]);
});

for (const [reason, key] of IDLE_REASONS) {
  test(`TC-session-report-caption-02 a session of ${reason} that handed nothing and began nothing gets one line with no figures, then the run totals`, async () => {
    const events = [start('10:00:00', 'S1'), limits('10:00:01', 10, 40), limits('10:02:00', 10, 41), at('10:02:10', 'handoff', { reason, handedOver: 0 }), start('11:00:00', 'S2')];

    const { lines, metrics } = await sentCaption(events, 'S1');

    assert.equal(lines[0], ru(key, { session: 'S1', reason }));
    assert.doesNotMatch(lines[0], /\+\d/);
    assert.equal(lines[1], runHead(metrics));
    assert.equal(lines.length, 2);
  });
}

test('TC-session-report-caption-02 a session that handed nothing but began a task gets the session line, not the idle one', () => {
  const lines = sessionLines([start('10:00:00', 'S1'), at('10:01:00', 'begin', { issue: 7001, branch: 'a/b', worktree: 'w1' }), at('10:09:00', 'handoff', { reason: 'stopped', handedOver: 0 })], 'S1');

  assert.match(lines[0], new RegExp(ru('captionReasonStopped')));
  assert.notEqual(lines[0], ru('captionSessionIdleStopped', { session: 'S1' }));
});

test('TC-session-report-caption-03 a session with no handoff says its end is unknown and shows no reason', async () => {
  const { lines, metrics } = await sentCaption([start('10:00:00', 'S1'), at('10:10:00', 'merged', { issue: 7001, pr: 1 })], 'S1');

  assert.equal(lines[0], ru('captionSessionEndUnknown', { session: 'S1' }));
  assert.equal(lines[1], runHead(metrics));
});

test('TC-session-report-caption-03 a session id with no session_start gives the same line and no crash', async () => {
  const { lines, metrics } = await sentCaption(working, 'GONE');

  assert.equal(lines[0], ru('captionSessionEndUnknown', { session: 'GONE' }));
  assert.equal(lines[1], runHead(metrics));
});

test('TC-session-report-caption-05 with no session the caption of the basic fixture is the run-wide one', async () => {
  const { journal, projects } = copyRun('basic');
  const result = await main([journal, '--send', '--prices', PRICES, '--projects', projects], { service: connect({ url: service.url, token: service.token }) });

  const metrics = JSON.parse(readFileSync(result.metrics, 'utf8'));
  assert.equal(service.state.reports[0].caption, caption(metrics));
  assert.equal(service.state.reports[0].caption.split('\n')[0], ru('captionHead', { run: '2026-10-16', handed: 2, merged: 1, limits: ru('captionLimits', { five: '18%', week: '3%' }), lead: '63%', unpriced: '' }));
});

test('TC-session-report-caption-05 every text key of the session lines exists in strings.ru.json', () => {
  const strings = JSON.parse(readFileSync(fileURLToPath(new URL('../../../strings.ru.json', import.meta.url)), 'utf8'));
  const source = readFileSync(fileURLToPath(new URL('../../../analyze/sessions/caption.mjs', import.meta.url)), 'utf8');
  const keys = [...source.matchAll(/'(caption[A-Za-z]+)'/g)].map((match) => match[1]);

  assert.ok(keys.length >= 9);
  for (const key of [...keys, 'captionRunHead']) assert.ok(key in strings, key);
});

test('TC-session-report-caption-05 with a session and 40 tasks the caption stays within 1024 characters and keeps the session lines whole', () => {
  const tasks = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [String(7000 + index), { share5h: index / 10, runShare: index / 780, rounds: 1, agents: 1 }]));
  const metrics = { run: RUN, handed: 40, merged: 40, limit5h: 79, limit7d: 5, leadShare: 0.3, unpriced: [], tasks };
  const opening = sessionLines(working, 'S1');

  const lines = caption(metrics, opening).split('\n');

  assert.ok(lines.join('\n').length <= 1024);
  assert.equal(lines[0], opening[0]);
  assert.match(lines[1], new RegExp(RUN));
  assert.equal(lines[2], ru('captionTask5h', { key: 7039, share: 3.9 }));
  assert.equal(lines.at(-1), ru('captionMore', { count: Number(lines.at(-1).match(/\d+/)[0]) }));
});

test('TC-session-report-caption-05 a session line too long for the limit is kept and the tasks go', () => {
  const metrics = { run: RUN, handed: 1, merged: 1, limit5h: 1, limit7d: 1, leadShare: 0.3, unpriced: [], tasks: { 7001: { share5h: 1, runShare: 1 } } };
  const opening = ['x'.repeat(1000)];

  const lines = caption(metrics, opening).split('\n');

  assert.equal(lines[0], opening[0]);
  assert.equal(lines.at(-1), ru('captionMore', { count: 1 }));
});

const weekLimits = (clock, week) => at(clock, 'limits', { used: { '7d': week }, resets: RESETS });

test('TC-optional-five-hour-window-04 a session that saw only the week names only the week', () => {
  const lines = sessionLines([start('10:00:00', 'S1'), weekLimits('10:00:01', 40), weekLimits('10:09:00', 42), at('10:10:00', 'handoff', { reason: 'batch', handedOver: 1 })], 'S1');

  assert.deepEqual(lines, [ru('captionSessionWeek', { session: 'S1', reason: ru('captionReasonBatch'), handed: 1, merged: 0, week: '+2%' })]);
});

test('TC-optional-five-hour-window-04 a session that saw both windows keeps its line', () => {
  const lines = sessionLines([start('10:00:00', 'S1'), limits('10:00:01', 10, 40), limits('10:09:00', 13, 42), at('10:10:00', 'handoff', { reason: 'batch', handedOver: 1 })], 'S1');

  assert.deepEqual(lines, [ru('captionSession', { session: 'S1', reason: ru('captionReasonBatch'), handed: 1, merged: 0, five: '+3%', week: '+2%' })]);
});
