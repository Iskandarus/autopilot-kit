import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { analyze } from '../../../analyze/analyze.mjs';
import { sessionTasks } from '../../../analyze/sessions/tasks.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { PRICES } from '../support.mjs';
import { sendRun } from '../session-data/support.mjs';
import { OPUS, SONNET, at, at3, ready, sessionRun, start, taskJournal } from './support.mjs';

const tasksOfQuestions = (events) => sessionTasks(events, 'S1', { leads: [], agents: [], prices: PRICES });

test('TC-no-task-ask-04 the issue of a question of no task is no task of the session, and the issue of a question on a task is', () => {
  const begin = (issue, minute) => at3('begin', minute, { issue, branch: `a/${issue}`, worktree: `w${issue}` });
  const events = [start('S1', 0), begin(7, 5), at3('ask', 10, { issue: 90, noTask: true }), at3('ask', 11, { issue: 7 })];

  const tasks = tasksOfQuestions(events);

  assert.deepEqual(tasks.map(([key]) => key), ['7']);
  assert.equal(tasks[0][1].questions, 1);

  const asked = tasksOfQuestions([...events.slice(0, 2), at3('ask', 10, { issue: 90 }), events[3]]);
  assert.deepEqual(asked.map(([key]) => key), ['7', '90']);
});

const RESETS ={ '5h': 1761000000, '7d': 1761500000 };
const week = (minute, used) => ({ ts: at(minute, 2), event: 'limits', used: { '7d': used }, resets: { '7d': RESETS['7d'] } });
const both = (minute, five, used) => ({ ts: at(minute, 2), event: 'limits', used: { '5h': five, '7d': used }, resets: RESETS });
const begin = (issue, minute) => at3('begin', minute, { issue, branch: `a/${issue}`, worktree: `w${issue}` });
const handoff = (minute, reason, handedOver) => at3('handoff', minute, { reason, handedOver });
const LEAD = [{ model: OPUS, output: 0 }];
const agent = (id, output) => ({ id, messages: [{ model: SONNET, output }] });
const journalOf = (tasks) => taskJournal(Object.entries(tasks).map(([issue, agents]) => ({ issue, agents })));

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

async function sentOf(spec, session) {
  const run = sessionRun(spec);
  const printed = await sendRun(service, run, ['--session', session]);
  assert.equal(printed.sent, true);
  return { body: service.state.sessions.at(-1).body, metrics: JSON.parse(readFileSync(printed.metrics, 'utf8')), printed, run };
}

const FIGURES = [
  ['5h', [both(61, 10, 50), both(90, 50, 70)], (task) => task.share_5h, [2, 38]],
  ['7d', [week(61, 50), week(90, 70)], (task) => task.share_7d, [1, 19]],
  ['run share', [], (task) => Math.round(task.run_share * 100), [1, 19]],
];

for (const [name, limits, figure, [small, large]] of FIGURES) {
  test(`TC-session-caption-tasks-02 the biggest task of the run is sent with its S2 ${name} figure and a smaller run share of S2 than the larger S2 task`, async () => {
    const events = [start('S1', 0), begin(5, 5), handoff(50, 'batch', 0), start('S2', 60), ...limits, begin(5, 62), ready(7, 80), handoff(100, 'batch', 1)];

    const { body, metrics } = await sentOf(specOf({ s1: [agent('a5', 80000)], s2: [agent('b5', 1000), agent('a7', 19000)], tasks: { 5: ['a5', 'b5'], 7: ['a7'] }, events }), 'S2');

    assert.equal(metrics.tasks['5'].runShare, 0.81);
    assert.deepEqual([figure(body.tasks['7']), figure(body.tasks['5'])], [large, small]);
    assert.ok(body.tasks['7'].run_share > body.tasks['5'].run_share);
  });
}

for (const name of ['begin', 'ready', 'ask', 'round']) {
  test(`TC-session-caption-tasks-03 a task with only a ${name} event in the span and no agent is sent with a 0 share, and an earlier task is not`, async () => {
    const extra = name === 'round' ? { kind: 'review' } : name === 'begin' ? { branch: 'a/11', worktree: 'w11' } : {};
    const events = [start('S1', 0), begin(9, 5), handoff(50, 'batch', 0), start('S2', 60), both(61, 10, 20), at3(name, 65, { issue: 11, ...extra }), ready(7, 70), both(90, 30, 40), handoff(100, 'batch', 1)];

    const { body } = await sentOf(specOf({ s1: [agent('a9', 5000)], s2: [agent('a7', 5000)], tasks: { 7: ['a7'], 9: ['a9'] }, events }), 'S2');

    assert.deepEqual(Object.keys(body.tasks).sort(), ['11', '7']);
    assert.equal(body.tasks['7'].share_5h, 20);
    assert.equal(body.tasks['11'].share_5h, 0);
    assert.equal(body.tasks['11'].rounds, name === 'round' ? 1 : 0);
  });
}

test('TC-session-caption-tasks-04 a session that handed nothing and began nothing is sent with its reason and no task', async () => {
  const events = [start('S1', 0), begin(5, 5), ready(5, 20), handoff(50, 'batch', 1), start('S2', 60), handoff(100, 'nothing_left', 0)];

  const { body } = await sentOf(specOf({ s1: [agent('a5', 9000)], s2: [], tasks: { 5: ['a5'] }, events }), 'S2');

  assert.deepEqual(body.tasks, {});
  assert.deepEqual([body.handed, body.merged, body.begun, body.end_reason], [0, 0, 0, 'nothing_left']);
  assert.equal(body.run.id, '2026-10-20');
});

const RUN_SPEC = () => specOf({
  s1: [agent('a5', 9000)],
  s2: [agent('a7', 3000), agent('a8', 1000)],
  tasks: { 5: ['a5'], 7: ['a7'], 8: ['a8'] },
  events: [start('S1', 0), week(1, 30), ready(5, 20), handoff(50, 'batch', 1), start('S2', 60), week(61, 40), ready(7, 70), ready(8, 71), week(90, 60), handoff(100, 'batch', 2)],
});

test('TC-session-caption-tasks-05 the run sent with S2 holds every task of the run with its run share, as metrics.tasks has it', async () => {
  const { body, metrics, run } = await sentOf(RUN_SPEC(), 'S2');
  const bare = analyze(run.journal, { prices: PRICES, projects: run.projects });

  assert.deepEqual(Object.keys(body.run.tasks).sort(), ['5', '7', '8']);
  for (const [key, task] of Object.entries(metrics.tasks)) assert.equal(body.run.tasks[key].run_share, task.runShare, key);
  assert.deepEqual(bare.metrics.tasks, metrics.tasks);
});

test('TC-session-caption-tasks-06 the files written for S2 still hold every task with its run total, and the data holds the tasks of S2', async () => {
  const { body, metrics, printed } = await sentOf(RUN_SPEC(), 'S2');

  const md = readFileSync(printed.md, 'utf8');
  for (const key of ['5', '7', '8']) {
    assert.match(md, new RegExp(`\\| ${key} \\|`));
    assert.equal(metrics.tasks[key].agents, 1);
  }
  assert.deepEqual(Object.keys(body.tasks).sort(), ['7', '8']);
});

test('TC-session-caption-tasks-06 a session of 40 tasks is sent with all 40, none cut', async () => {
  const issues = Array.from({ length: 40 }, (_, index) => 7000 + index);
  const spec = {
    sessions: [{ id: 'S1', lead: LEAD, agents: issues.map((issue) => agent(`a${issue}`, 1000 + issue)) }],
    events: [start('S1', 0), both(1, 10, 20), ...issues.map((issue, index) => ready(issue, 2 + index)), both(80, 50, 60), handoff(90, 'batch', 40)],
    journal: journalOf(Object.fromEntries(issues.map((issue) => [issue, [`a${issue}`]]))),
  };

  const { body } = await sentOf(spec, 'S1');

  assert.deepEqual(Object.keys(body.tasks).sort(), issues.map(String));
  assert.equal(body.handed, 40);
});
