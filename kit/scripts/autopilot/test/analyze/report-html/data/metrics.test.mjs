import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OPUS, SONNET, analyzeSessions, at3, limits, ready, start, taskJournal } from '../../sessions/support.mjs';

const A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const LEAD = [{ model: OPUS, output: 1000 }];
const WORK = [{ id: 'a1', messages: [{ model: SONNET, output: 3000 }] }];

const run = (events, agents = []) => analyzeSessions({ sessions: [{ id: A, lead: LEAD, agents }, { id: B, lead: LEAD }], events, journal: taskJournal([{ issue: 7401, agents: agents.map((agent) => agent.id) }]) }).metrics;

test('TC-run-report-glance-07 a session row holds its start, duration, end reason, own limit use and share of the run', () => {
  const events = [start(A, 0), limits(1, 10, 20), limits(25, 41, 50), at3('handoff', 30, { reason: 'batch', handedOver: 1 }), start(B, 90), limits(91, 3, 5), at3('handoff', 99, { reason: 'stopped', handedOver: 0 })];

  const [first, second] = run(events, WORK).sessions;

  assert.equal(first.startedAt, '2026-10-20T09:00:00.000Z');
  assert.equal(first.durationMin, 30);
  assert.equal(first.endReason, 'batch');
  assert.deepEqual([first.used5h, first.used7d], [31, 30]);
  assert.equal(second.endReason, 'stopped');
  assert.equal(second.durationMin, 9);
  assert.ok(first.runShare > second.runShare);
  assert.ok(Math.abs(first.runShare + second.runShare - 1) < 0.002);
});

test('TC-run-report-glance-07 a session with no handoff has no duration and no end reason', () => {
  const [first] = run([start(A, 0), limits(1, 10, 20)]).sessions;

  assert.deepEqual([first.durationMin, first.endReason, first.used5h], [null, null, null]);
});

test('TC-run-report-glance-07 a task is merged when a merge follows its last ready, waiting when it does not, and sent_back counts', () => {
  const events = [
    start(A, 0), ready(7401, 5, { pr: 811 }), at3('merged', 10, { issue: 7401, pr: 811 }),
    ready(7402, 6, { pr: 812 }), at3('sent_back', 11, { issue: 7402 }),
    ready(7403, 7, { pr: 813 }), at3('merged', 12, { issue: 7403, pr: 813 }), ready(7403, 13, { pr: 813 }),
  ];

  const { tasks } = run(events);

  assert.deepEqual([tasks[7401].outcome, tasks[7401].pr, tasks[7401].sentBack], ['merged', 811, 0]);
  assert.deepEqual([tasks[7402].outcome, tasks[7402].pr, tasks[7402].sentBack], ['waiting', 812, 1]);
  assert.equal(tasks[7403].outcome, 'waiting');
});

test('TC-run-report-glance-07 a task begun but never handed is in progress only when it had agents', () => {
  const events = [start(A, 0), at3('begin', 1, { issue: 7401 }), at3('begin', 1, { issue: 7402 })];

  const { tasks } = run(events, WORK);

  assert.equal(tasks[7401].outcome, 'in_progress');
  assert.equal(tasks[7402].outcome, null);
  assert.equal(tasks[7402].pr, null);
});

test('TC-run-report-glance-07 a session row names the tasks it handed and an agent row holds its model, tokens, cost and share of the run', () => {
  const events = [start(A, 0), ready(7401, 5, { pr: 811 }), ready(7401, 6, { pr: 811 }), start(B, 90)];

  const metrics = run(events, WORK);

  assert.deepEqual(metrics.sessions.map((row) => row.handedTasks), [['7401'], []]);
  const [agent] = metrics.agentContexts;
  assert.equal(agent.model, SONNET);
  assert.equal(agent.tokens, 3000);
  assert.ok(agent.cost > 0);
  assert.ok(agent.runShare > 0 && agent.runShare < 1);
  assert.ok(Math.abs(agent.runShare - metrics.sessions[0].runShare) < metrics.sessions[0].runShare);
});

test('TC-run-report-glance-13 the metrics keep every limits sample with its time and both uses, in time order', () => {
  const events = [start(A, 0), limits(25, 41, 50), limits(1, 10, 20), { ts: at3('x', 3).ts, event: 'limits', used: { '5h': 7 }, resets: {} }];

  const { limitSamples } = run(events);

  assert.deepEqual(limitSamples.map((sample) => [sample.used5h, sample.used7d]), [[10, 20], [7, null], [41, 50]]);
  assert.ok(limitSamples.every((sample) => /^2026-10-20T09:/.test(sample.at)));
});
