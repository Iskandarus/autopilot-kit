import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DECIDE } from '../../../../service/events.mjs';
import { ISSUE, PR, PRESSED, mergedPull } from '../../merged-on-github/support.mjs';
import { ANSWER_WORDS, SENT_BACK_WORDS, WORDS, archivedWorld, assertBack, issuesIn, sendBack, unarchiveCalls } from './support.mjs';

const STAYS_OPEN = `PR #${PR} is merged, and the issue stays open for the rest of its work.`;

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

test('TC-archived-card-comes-back-01 a Send back on a task with an archived card brings the card back to Todo with the words on the issue once', async (t) => {
  world = await archivedWorld();
  const calls = unarchiveCalls(t);
  const event = sendBack(world);

  const result = await world.next();

  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.sentBack, [{ issue: ISSUE, pr: PR, cardUnarchived: true }]);
  assertBack(world, event);
  assert.deepEqual(world.issue(), ['OPEN', ['reopened']]);
  assert.deepEqual(world.comments(), [SENT_BACK_WORDS]);
  assert.deepEqual(issuesIn(result.reopened), [ISSUE]);
  assert.deepEqual(calls, [`ITEM-${ISSUE}`]);
  assert.deepEqual(world.journal.filter((line) => line.startsWith('card ')), [`card ${ISSUE} unarchived`]);

  const second = await world.next();

  assert.deepEqual([second.failed, second.merged, second.sentBack], [[], [], undefined]);
  assert.deepEqual(world.comments(), [SENT_BACK_WORDS]);
});

test('TC-archived-card-comes-back-01 an answer pressed on a question of a task with an archived card is on the issue once and brings the card back to Todo', async () => {
  world = await archivedWorld({ asked: true });
  const event = world.service.addEvent('answer', { issue: ISSUE, data: { kind: 'text', option: null, text: WORDS } });

  const result = await world.next();

  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.answered, [{ issue: ISSUE, answer: WORDS, question: 'Which name?', options: ['Keep the name (recommended)', 'Rename'], decide: DECIDE, cardUnarchived: true }]);
  assertBack(world, event);
  assert.deepEqual(world.comments().filter((text) => text.startsWith("Owner's answer")), [ANSWER_WORDS]);
  assert.deepEqual(issuesIn(result.todo), [ISSUE]);

  await world.next();

  assert.deepEqual(world.comments().filter((text) => text.startsWith("Owner's answer")), [ANSWER_WORDS]);
});

test('TC-archived-card-comes-back-06 a Send back on a card that is not archived moves it to Todo with no unarchive and no cardUnarchived', async (t) => {
  world = await archivedWorld({ archived: false });
  const calls = unarchiveCalls(t);
  const event = sendBack(world);

  const result = await world.next();

  assert.deepEqual(result.sentBack, [{ issue: ISSUE, pr: PR }]);
  assert.deepEqual(result.failed, []);
  assertBack(world, event);
  assert.deepEqual(calls, []);
});

test('TC-archived-card-comes-back-06 a Merge that leaves the issue open on a card that is not archived moves it to Todo with no unarchive and no cardUnarchived', async (t) => {
  world = await archivedWorld({ archived: false, pull: mergedPull({ closes: [] }) });
  const calls = unarchiveCalls(t);
  const event = world.service.addEvent('merge', { issue: ISSUE, pr: PR, data: PRESSED });

  const result = await world.next();

  assert.deepEqual(result.merged, [{ pr: PR, issue: ISSUE, sha: 'abc1234', pulled: true, stillOpen: true, status: 'todo' }]);
  assert.deepEqual(result.failed, []);
  assertBack(world, event);
  assert.deepEqual(world.comments(), [STAYS_OPEN]);
  assert.deepEqual(calls, []);
});
