import { at, runNext, task } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const issue = 8009;
const round = (minute, kind, by) => at(minute, 'round', { issue, kind, ...(by ? { by } : {}) });
const THREE_ROUNDS = [at(1, 'begin', { issue }), round(2, 'review'), round(3, 'fixer'), at(4, 'reopen', { issue }), round(5, 'qa')];
const BEGUN = at(6, 'begin', { issue });
const SPENT = { name: 'ask', by: 'lead', reason: 'it has had 3 rounds and the owner has not acted since the last' };

const actionAfter = async (events) => (await runNext({ issues: { [issue]: task(issue, {}, ['reopened']) }, run: { events } })).actions[issue];

const EXAMPLES = [
  ['a third round recorded by reopen with no begin after it is still to be used', [], 'begin', 'core'],
  ['a begin after the third round has used it', [BEGUN], 'ask', 'lead'],
  ['a send back of the owner after that allows the next round', [BEGUN, at(7, 'sent_back', { issue })], 'begin', 'core'],
];

for (const [name, more, action, by] of EXAMPLES) {
  test(`TC-next-action-04 ${name}`, async () => {
    const given = await actionAfter([...THREE_ROUNDS, ...more]);
    assert.deepEqual([given.name, given.by], [action, by]);
    if (action === 'ask') assert.deepEqual(given, SPENT);
  });
}

test('a third round used with no begin, since the task went to the testers after it, asks the owner', async () => {
  const events = [at(1, 'begin', { issue }), round(2, 'qa'), at(3, 'begin', { issue }), round(4, 'review'), round(5, 'fixer'), at(6, 'test_queue', { issue, needs: ['desktop'] }), at(8, 'reopen', { issue })];
  assert.deepEqual(await actionAfter(events), SPENT);
});

test('two rounds, both used, and a begin of another task leave the row free', async () => {
  const used = [round(2, 'review'), round(3, 'qa'), BEGUN];
  assert.equal((await actionAfter(used)).name, 'begin');
  assert.equal((await actionAfter([...THREE_ROUNDS, at(6, 'begin', { issue: 8001 })])).name, 'begin');
});

const PUSH_CONFLICT = [at(1, 'begin', { issue }), round(2, 'review'), round(3, 'fixer'), round(10, 'conflict')];
const TAKEN_BACK = [...PUSH_CONFLICT.slice(0, -1), at(4, 'test_queue', { issue, needs: ['desktop'] }), round(10, 'conflict', 'test-take')];
const TESTED = [at(4, 'test_queue', { issue, needs: ['desktop'] }), at(5, 'test_take', { issue, group: 'desktop' }), at(6, 'qa', { issue, group: 'desktop', result: 'pass', left: [] })];
const withTests = [...PUSH_CONFLICT.slice(0, -1), ...TESTED, PUSH_CONFLICT.at(-1)];

const SPENT_ORDERS = [
  ['a conflict round of push and nothing after', PUSH_CONFLICT],
  ['a conflict round of push after the testers passed the task', withTests],
  ['a conflict round of push on a task sent to the testers before', [...PUSH_CONFLICT.slice(0, -1), TESTED[0], PUSH_CONFLICT.at(-1)]],
  ...['test_take', 'qa', 'review'].map((event) => [`a conflict round of push and then ${event}`, [...PUSH_CONFLICT, at(11, event, { issue })]]),
  ...['test_take', 'qa', 'review', 'checks', 'ready', 'begin'].map((event) => [`a conflict round of test-take and then ${event}`, [...TAKEN_BACK, at(11, event, { issue })]]),
  ...['test_take', 'qa', 'review', 'ready'].map((event) => [`a qa round and then ${event}`, [round(2, 'review'), round(3, 'fixer'), round(4, 'qa'), at(5, event, { issue })]]),
  ['a round of a kind the kit does not write', [round(2, 'review'), round(3, 'fixer'), round(4, 'other')]],
  ['review, review, fixer and then the checks', [round(2, 'review'), round(3, 'review'), round(4, 'fixer'), at(5, 'checks', { issue, result: 'pass' })]],
  ['review, qa and a review as the last', [round(2, 'review'), round(3, 'qa'), round(4, 'review')]],
  ['a conflict round and then the checks', [round(2, 'review'), round(3, 'fixer'), round(4, 'conflict'), at(5, 'checks', { issue, result: 'pass' })]],
  ['a conflict round and then ready', [round(2, 'review'), round(3, 'fixer'), round(4, 'conflict'), at(5, 'ready', { issue })]],
  ['a conflict round and then a begin', [round(2, 'review'), round(3, 'fixer'), round(4, 'conflict'), at(5, 'begin', { issue })]],
];

const CASE_ORDERS = [
  ['review, review, fixer and nothing after', [round(2, 'review'), round(3, 'review'), round(4, 'fixer')]],
  ['review, review, fixer and then a reopen', [round(2, 'review'), round(3, 'review'), round(4, 'fixer'), at(5, 'reopen', { issue })]],
  ['review, fixer, qa and then a reopen that answered capped', [round(2, 'review'), round(3, 'fixer'), round(4, 'qa'), at(5, 'test_take', { issue, group: 'desktop' }), at(6, 'qa', { issue, result: 'fail' }), at(7, 'reopen', { issue })]],
];

for (const [name, events] of SPENT_ORDERS) {
  test(`a used third round asks the owner: ${name}`, async () => {
    assert.deepEqual(await actionAfter(events), SPENT);
  });
}

for (const [name, events] of CASE_ORDERS) {
  test(`TC-next-action-08 a used third round asks the owner: ${name}`, async () => {
    assert.deepEqual(await actionAfter(events), SPENT);
  });
}

test('an owner round is used once the checks ran after it', async () => {
  const events = [...THREE_ROUNDS, BEGUN, at(7, 'answered', { issue }), round(8, 'owner'), at(9, 'checks', { issue, result: 'pass' })];
  assert.deepEqual(await actionAfter(events), { ...SPENT, reason: SPENT.reason.replace('3 rounds', '4 rounds') });
});

const UNUSED_ORDERS = [
  ['a conflict round test-take recorded', TAKEN_BACK],
  ['a qa round and then only checks', [round(2, 'review'), round(3, 'fixer'), round(4, 'qa'), at(5, 'checks', { issue, result: 'pass' })]],
  ['an owner round after the owner acted', [...THREE_ROUNDS, BEGUN, at(7, 'answered', { issue }), round(8, 'owner')]],
];

for (const [name, events] of UNUSED_ORDERS) {
  test(`a last round still to be used is begun: ${name}`, async () => {
    assert.equal((await actionAfter(events)).name, 'begin');
  });
}
