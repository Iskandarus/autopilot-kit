import { inBlocked, runNext, task } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const page = (count) => Array.from({ length: count }, (none, index) => [8100 + index, 'closed']);
const actionsWith = async (blockers, labels) => (await runNext({ issues: { 8001: task(8001), 8014: inBlocked(8014, labels) }, blockers: { 8001: blockers, 8014: blockers } }));

test('TC-next-action-07 a blocker whose state is unknown gives the Lead the row to take and the blocked one and names it', async () => {
  const expected = { name: 'lead', by: 'lead', reason: 'the blockers are not readable: 8198 is neither open nor closed' };
  const { actions } = await actionsWith([[8198, 'unknown'], [8197, 'closed']]);
  assert.deepEqual(actions, { 8001: expected, 8014: expected });
  assert.equal((await actionsWith([[8198, undefined]])).actions[8014].name, 'lead');
});

test('the state of a blocker is read in any letter case', async () => {
  const closed = await actionsWith([[8198, 'CLOSED']]);
  const open = await actionsWith([[8199, 'Open']]);
  assert.deepEqual([closed.actions[8001].name, closed.actions[8014].name], ['begin', 'unblock']);
  assert.deepEqual([open.actions[8001].name, open.actions[8014].name], ['block', 'wait']);
});

test('a full first page of blockers is not the whole of them and goes to the Lead, one fewer is', async () => {
  const full = await actionsWith(page(30));
  const { actions } = await actionsWith(page(29));
  assert.deepEqual(full.actions[8014], { name: 'lead', by: 'lead', reason: 'the blockers are not readable past the first 30' });
  assert.equal(full.actions[8001].name, 'lead');
  assert.deepEqual([actions[8001].name, actions[8014].name], ['begin', 'unblock']);
});

test('the blockers of a blocked row with the label on-hold are not read', async () => {
  const seen = [];
  const read = (labels) => runNext({ issues: { 8014: inBlocked(8014, labels) }, blockers: { 8014: page(1) }, prepare: ({ model }) => seen.push(model) });
  await read(['on-hold']);
  await read([]);
  assert.deepEqual(seen.map(({ commands }) => commands.filter((line) => line.includes('dependencies/blocked_by')).length), [0, 1]);
});
