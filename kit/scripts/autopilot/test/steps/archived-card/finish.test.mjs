import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ISSUE, finishWorld } from '../finish-task/support.mjs';

let world;

afterEach(() => world.service.close());

test('TC-close-archived-card-05 finish on an archived card ends the task, names the column it stays in and writes no card', async () => {
  world = await finishWorld();
  world.github.board.set(ISSUE, 'In progress');
  world.github.archived.add(ISSUE);

  const answer = await world.finish();

  assert.deepEqual([answer.ok, answer.closed, answer.card, answer.cardArchived, answer.agent], [true, true, 'In progress', true, { ok: true }]);
  assert.deepEqual(world.rows(), []);
  assert.deepEqual(world.card(), ['In progress', 'flutter']);
  assert.equal(world.journal.some((line) => line.startsWith('board') || line.startsWith('agent')), false);

  const again = await world.finish();

  assert.deepEqual([again.ok, again.commented, again.closed], [true, false, false]);
  assert.equal(world.comments().length, 1);
});
