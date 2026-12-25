import { at, runNext, task } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const issue = 8009;
const HEAD = 'a'.repeat(40);
const BRANCH = 'core/pause';
const round = (minute, kind) => at(minute, 'round', { issue, kind });
const launch = (minute, head = HEAD, role = 'core') => at(minute, 'launch', { issue, role, branch: BRANCH, head });
const started = (minute, agent, role = 'core') => at(minute, 'launch_started', { issue, role, agent });
const ended = (minute, agent, outcome = 'done', role = 'core') => at(minute, 'launch_ended', { issue, role, agent, outcome });
const pass = (minute, agent) => [launch(minute), started(minute, agent), ended(minute, agent)];

const TWO_USED = [at(1, 'begin', { issue }), ...pass(2, 'a1'), round(3, 'review'), ...pass(4, 'a2'), round(5, 'fixer'), ...pass(6, 'f1')];

async function nameAfter(events, flow = { review: false, next: true, launch: true }) {
  const { actions } = await runNext({ issues: { [issue]: task(issue, {}, ['reopened']) }, run: { events }, flow });
  return actions[issue].name;
}

const ORDERS = [
  ['a review round recorded by hand and no agent after it', [round(7, 'review')], 'begin', 'ask'],
  ['a qa round and a begin with no agent after it', [round(7, 'qa'), at(8, 'begin', { issue })], 'begin', 'ask'],
  ['a qa round whose agent started', [round(7, 'qa'), launch(8), started(8, 'a3'), ended(9, 'a3')], 'ask', 'begin'],
  ['a qa round whose launch no branch stands at any more', [round(7, 'qa'), launch(8, 'b'.repeat(40))], 'ask', 'begin'],
  ['a qa round the reviewer and the test designer were started after', [round(7, 'qa'), started(8, 'r1', 'reviewer'), ended(9, 'r1', 'done', 'reviewer')], 'begin', 'begin'],
  ['a qa round and then the testers', [round(7, 'qa'), at(8, 'test_queue', { issue, needs: ['desktop'] })], 'ask', 'ask'],
];

for (const [name, more, withLaunch, without] of ORDERS) {
  test(`next goes by the agents launch recorded, and as before with flow.launch off: ${name}`, async () => {
    assert.equal(await nameAfter([...TWO_USED, ...more]), withLaunch);
    assert.equal(await nameAfter([...TWO_USED, ...more], { review: false, next: true }), without);
  });
}

test('next goes by the events after the round where no launch of the task is recorded, with flow.launch on too', async () => {
  const events = [at(1, 'begin', { issue }), round(2, 'review'), round(3, 'fixer')];
  assert.equal(await nameAfter([...events, round(4, 'review')]), 'ask');
  assert.equal(await nameAfter([...events, round(4, 'qa')]), 'begin');
});

test('next reads the waiting line of a launch as no agent and no line of another form', async () => {
  const state = [`### ${issue} Pause`, '', '- branch: core/pause', '- launch: core | sonnet | 2026-12-24T10:00:00.000Z'];
  const { actions } = await runNext({ issues: { [issue]: task(issue) }, run: { state } });
  assert.equal(actions[issue].name, 'begin');
});
