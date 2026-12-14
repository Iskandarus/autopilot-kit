import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { holdLock } from '../../leftovers/marks/support.mjs';
import { CLOSE, EVIDENCE, ISSUE, TICKED, finishWorld } from './support.mjs';

let world;

afterEach(() => world.service.close());

const MARK = '\n\n<!-- autopilot finish -->';

function assertFinished(answer, { commented = true, closed = true } = {}) {
  assert.deepEqual([answer.ok, answer.issue, answer.commented, answer.closed, answer.card, answer.ledger], [true, ISSUE, commented, closed, 'Done', { ok: true, marked: 1 }]);
  assert.deepEqual(world.comments(), [`${EVIDENCE}${MARK}`]);
  assert.equal(world.state(), 'CLOSED');
  assert.equal(world.github.issues[ISSUE].body, TICKED);
  assert.deepEqual(world.card(), ['Done', null]);
  assert.deepEqual(world.rows(), []);
  assert.deepEqual(world.ledger(), ['left']);
}

test('TC-finish-task-01 a merged task whose worktree is gone ends in Done with its evidence, close, row and ledger, and a second call changes nothing', async () => {
  world = await finishWorld();

  const answer = await world.finish();

  assertFinished(answer);
  assert.deepEqual(world.merged(), [[ISSUE, true]]);
  assert.deepEqual(world.journal, [`comment ${ISSUE}`, `closed ${ISSUE}`, `board ${ISSUE} Done`, `agent ${ISSUE} cleared`, `row ${ISSUE} removed`]);

  const again = await world.finish();

  assert.deepEqual([again.ok, again.already, again.commented], [true, true, undefined]);
  assert.equal(world.comments().length, 1);
  assert.deepEqual(world.merged(), [[ISSUE, true]]);
});

test('an issue closed by hand with its card still in Todo is ended with closed false', async () => {
  world = await finishWorld();
  world.github.issues[ISSUE].state = 'CLOSED';

  assertFinished(await world.finish(), { closed: false });

  assert.equal(world.github.restCalls.some(({ line }) => line === CLOSE), false);
});

test('TC-finish-task-05 a close refused leaves the evidence and the card in Todo, and the same call ends the task with one comment', async () => {
  world = await finishWorld();
  world.github.restFailures[CLOSE] = ['gh: Resource not accessible by personal access token (HTTP 403)'];

  const refused = await world.finish();

  assert.deepEqual([refused.ok, refused.retry, refused.done], [false, true, ['commented']]);
  assert.match(refused.reason, /Resource not accessible by personal access token \(HTTP 403\)/);
  assert.deepEqual([world.comments().length, world.state(), world.card()[0], world.rows()], [1, 'OPEN', 'Todo', [ISSUE]]);

  assertFinished(await world.finish(), { commented: false });
  assert.equal(world.comments().length, 1);
});

test('TC-finish-task-05 a card that did not move leaves the issue closed, and the same call moves it with one comment', async () => {
  world = await finishWorld();
  world.github.writesRefused = true;

  const refused = await world.finish();

  assert.deepEqual([refused.ok, refused.retry, refused.done], [false, true, ['commented', 'closed']]);
  assert.equal(refused.reason, `The card of issue ${ISSUE} did not move to Done.`);
  assert.deepEqual([world.comments().length, world.state(), world.card()[0], world.rows(), world.ledger()], [1, 'CLOSED', 'Todo', [ISSUE], ['in use']]);

  world.github.writesRefused = false;
  assertFinished(await world.finish(), { commented: false, closed: false });
  assert.equal(world.comments().length, 1);
});

test('TC-finish-task-05 a ledger whose lock is held is told in the answer with the card in Done, and the next call marks it', async () => {
  world = await finishWorld();
  const release = holdLock(world.context);

  const first = await world.finish();
  release();

  assert.deepEqual([first.ok, first.ledger.ok, typeof first.ledger.reason], [true, false, 'string']);
  assert.deepEqual(world.card(), ['Done', null]);
  assert.deepEqual(world.ledger(), ['in use']);

  const second = await world.finish();

  assert.deepEqual([second.ok, second.already, second.ledger], [true, true, { ok: true, marked: 1 }]);
  assert.deepEqual(world.ledger(), ['left']);
  assert.equal(world.comments().length, 1);
});
