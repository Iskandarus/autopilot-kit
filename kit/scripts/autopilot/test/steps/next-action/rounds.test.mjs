import { at, runNext, task } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const issue = 8009;
const round = (minute, kind) => at(minute, 'round', { issue, kind });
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
