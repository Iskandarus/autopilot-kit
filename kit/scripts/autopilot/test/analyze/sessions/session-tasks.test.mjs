import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { analyze, main } from '../../../analyze/analyze.mjs';
import { sessionLines } from '../../../analyze/sessions/caption.mjs';
import { connect } from '../../../service/api.mjs';
import { text as ru } from '../../../service/texts.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { PRICES } from '../support.mjs';
import { OPUS, SONNET, at, at3, ready, sessionRun, start, taskJournal } from './support.mjs';

const RESETS = { '5h': 1761000000, '7d': 1761500000 };
const week = (minute, used) => ({ ts: at(minute, 2), event: 'limits', used: { '7d': used }, resets: { '7d': RESETS['7d'] } });
const both = (minute, five, used) => ({ ts: at(minute, 2), event: 'limits', used: { '5h': five, '7d': used }, resets: RESETS });
const begin = (issue, minute) => at3('begin', minute, { issue, branch: `a/${issue}`, worktree: `w${issue}` });
const handoff = (minute, reason, handedOver) => at3('handoff', minute, { reason, handedOver });
const LEAD = [{ model: OPUS, output: 0 }];
const agent = (id, output) => ({ id, messages: [{ model: SONNET, output }] });
const journalOf = (tasks) => taskJournal(Object.entries(tasks).map(([issue, agents]) => ({ issue, agents })));
const client = () => connect({ url: service.url, token: service.token });

let service;

beforeEach(async () => {
  service = await fakeService();
});

afterEach(() => service.close());

const specOf = ({ s1, s2, events, tasks }) => ({
  sessions: [{ id: 'S1', lead: LEAD, agents: s1 }, { id: 'S2', lead: LEAD, agents: s2 }],
  events,
  journal: journalOf(tasks),
});

function captionOf(spec, session) {
  const run = sessionRun(spec);
  const result = analyze(run.journal, { prices: PRICES, projects: run.projects, session });
  return { lines: result.caption.split('\n'), metrics: result.metrics };
}

test('TC-session-caption-tasks-01 the caption of S2 lists tasks 7 then 8 with the shares of S2 only, and not task 5 of S1', () => {
  const events = [
    start('S1', 0), week(1, 30), begin(5, 5), ready(5, 20), week(40, 33), handoff(50, 'batch', 1),
    start('S2', 60), week(61, 50), begin(7, 62), ready(7, 70), ready(8, 71), week(90, 60), handoff(100, 'batch', 2),
  ];

  const { lines, metrics } = captionOf(specOf({ s1: [agent('a5', 9000)], s2: [agent('a7', 3000), agent('a8', 1000)], tasks: { 5: ['a5'], 7: ['a7'], 8: ['a8'] }, events }), 'S2');

  assert.equal(lines[0], sessionLines(events, 'S2')[0]);
  assert.equal(lines.length, 4);
  assert.equal(lines[2], ru('captionTask7d', { key: 7, share: 7.5 }));
  assert.equal(lines[3], ru('captionTask7d', { key: 8, share: 2.5 }));
  assert.ok('5' in metrics.tasks);
});

const FIGURES = [
  ['5h', [both(61, 10, 50), both(90, 50, 70)], 'captionTask5h', [2, 38]],
  ['7d', [week(61, 50), week(90, 70)], 'captionTask7d', [1, 19]],
  ['run fallback', [], 'captionTaskRun', [1, 19]],
];

for (const [name, limits, key, [small, large]] of FIGURES) {
  test(`TC-session-caption-tasks-02 the biggest task of the run shows its S2 ${name} figure and ranks below the larger S2 task`, () => {
    const events = [start('S1', 0), begin(5, 5), handoff(50, 'batch', 0), start('S2', 60), ...limits, begin(5, 62), ready(7, 80), handoff(100, 'batch', 1)];

    const { lines, metrics } = captionOf(specOf({ s1: [agent('a5', 80000)], s2: [agent('b5', 1000), agent('a7', 19000)], tasks: { 5: ['a5', 'b5'], 7: ['a7'] }, events }), 'S2');

    assert.equal(metrics.tasks['5'].runShare, 0.81);
    assert.deepEqual(lines.slice(2), [ru(key, { key: 7, share: large }), ru(key, { key: 5, share: small })]);
  });
}

for (const name of ['begin', 'ready', 'ask', 'round']) {
  test(`TC-session-caption-tasks-03 a task with only a ${name} event in the span and no agent is listed with a 0 share, and an earlier task is not`, () => {
    const extra = name === 'round' ? { kind: 'review' } : name === 'begin' ? { branch: 'a/11', worktree: 'w11' } : {};
    const events = [start('S1', 0), begin(9, 5), handoff(50, 'batch', 0), start('S2', 60), both(61, 10, 20), at3(name, 65, { issue: 11, ...extra }), ready(7, 70), both(90, 30, 40), handoff(100, 'batch', 1)];

    const { lines } = captionOf(specOf({ s1: [agent('a9', 5000)], s2: [agent('a7', 5000)], tasks: { 7: ['a7'], 9: ['a9'] }, events }), 'S2');

    assert.deepEqual(lines.slice(2), [ru('captionTask5h', { key: 7, share: 20 }), ru('captionTask5h', { key: 11, share: 0 })]);
  });
}

test('TC-session-caption-tasks-04 a session that handed nothing and began nothing shows its idle line and the run line, with no task line', () => {
  const events = [start('S1', 0), begin(5, 5), ready(5, 20), handoff(50, 'batch', 1), start('S2', 60), handoff(100, 'nothing_left', 0)];

  const { lines } = captionOf(specOf({ s1: [agent('a5', 9000)], s2: [], tasks: { 5: ['a5'] }, events }), 'S2');

  assert.equal(lines.length, 2);
  assert.equal(lines[0], ru('captionSessionIdleNothingLeft', { session: 'S2' }));
  assert.match(lines[1], /2026-10-20/);
});

const RUN_SPEC = () => specOf({
  s1: [agent('a5', 9000)],
  s2: [agent('a7', 3000), agent('a8', 1000)],
  tasks: { 5: ['a5'], 7: ['a7'], 8: ['a8'] },
  events: [start('S1', 0), week(1, 30), ready(5, 20), handoff(50, 'batch', 1), start('S2', 60), week(61, 40), ready(7, 70), ready(8, 71), week(90, 60), handoff(100, 'batch', 2)],
});

test('TC-session-caption-tasks-05 with no session the caption lists every task of the run by its run share and metrics.tasks is the same', async () => {
  const run = sessionRun(RUN_SPEC());
  const bare = analyze(run.journal, { prices: PRICES, projects: run.projects });
  const sent = await main([run.journal, '--send', '--prices', PRICES, '--projects', run.projects], { service: client() });

  const metrics = JSON.parse(readFileSync(sent.metrics, 'utf8'));
  const expected = Object.entries(metrics.tasks)
    .sort(([, a], [, b]) => b.runShare - a.runShare)
    .map(([key, task]) => ru('captionTask7d', { key, share: task.share7d }));
  assert.equal(expected.length, 3);
  assert.deepEqual(service.state.reports[0].caption.split('\n').slice(1), expected);
  assert.deepEqual(bare.metrics.tasks, metrics.tasks);
  assert.equal(bare.caption, service.state.reports[0].caption);
});

test('TC-session-caption-tasks-06 the files sent for S2 still hold every task with its run total', async () => {
  const run = sessionRun(RUN_SPEC());
  const sent = await main([run.journal, '--send', '--prices', PRICES, '--projects', run.projects, '--session', 'S2'], { service: client() });

  const md = readFileSync(sent.md, 'utf8');
  const html = readFileSync(sent.html, 'utf8');
  const metrics = JSON.parse(readFileSync(sent.metrics, 'utf8'));
  for (const key of ['5', '7', '8']) {
    assert.match(md, new RegExp(`\\| ${key} \\|`));
    assert.ok(html.includes(`#${key}`) || html.includes(`>${key}<`), key);
    assert.equal(metrics.tasks[key].agents, 1);
  }
  assert.equal(service.state.reports[0].caption.split('\n').length, 4);
});

test('TC-session-caption-tasks-06 a session of 40 tasks keeps its caption within 1024 characters and ends with the count left', () => {
  const issues = Array.from({ length: 40 }, (_, index) => 7000 + index);
  const spec = {
    sessions: [{ id: 'S1', lead: LEAD, agents: issues.map((issue) => agent(`a${issue}`, 1000 + issue)) }],
    events: [start('S1', 0), both(1, 10, 20), ...issues.map((issue, index) => ready(issue, 2 + index)), both(80, 50, 60), handoff(90, 'batch', 40)],
    journal: journalOf(Object.fromEntries(issues.map((issue) => [issue, [`a${issue}`]]))),
  };

  const { lines } = captionOf(spec, 'S1');

  const shown = lines.length - 3;
  assert.ok(lines.join('\n').length <= 1024);
  assert.equal(lines.at(-1), ru('captionMore', { count: 40 - shown }));
  assert.ok(shown > 0 && shown < 40);
});
