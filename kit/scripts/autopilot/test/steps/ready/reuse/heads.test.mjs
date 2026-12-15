import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { C1, C2, C4, HOLDER, ISSUE, PR, SIX_COMMANDS, T1, arrange, liftTitleRefusal, refuseTitleRead } from '../support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world;

afterEach(() => world?.service.close());

/** Makes the head of pull request 7205 answer C1 on its first read from now, and `moved` after it with the worktree on that commit too. */
function flipHead(moved) {
  let reads = 0;
  const head = () => {
    reads += 1;
    if (reads === 1) return C1;
    world.github.head = moved;
    return moved;
  };
  Object.defineProperty(world.github.pulls[PR], 'head', { configurable: true, get: head });
}

function steadyHead(head) {
  world.github.head = head;
  Object.defineProperty(world.github.pulls[PR], 'head', { configurable: true, writable: true, value: head });
}

/** Runs a ready whose title read is refused, then lifts the refusal and forgets its commands; answers that ready. */
async function refusedTitleRead() {
  refuseTitleRead(world.github);
  const answer = await world.ready();
  liftTitleRefusal(world.github);
  world.forget();
  return answer;
}

test('a ready whose pull request head moves to a commit of the same tree after its first read writes no checks mark, so the next ready runs all six checks', async () => {
  world = await arrange();
  assert.equal(world.github.trees[C4], T1);
  flipHead(C4);
  const first = await refusedTitleRead();
  assert.equal(first.retry, true, first.reason);
  steadyHead(C1);

  const second = await world.ready();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
});

test('a marked retry whose pull request head moves after its first read runs all six checks', async () => {
  world = await arrange();
  const first = await refusedTitleRead();
  assert.equal(first.retry, true, first.reason);
  flipHead(C2);

  const second = await world.ready();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
});

test('a ready whose checks ran on an uncommitted change writes no checks mark, so the next ready runs all six checks', async () => {
  world = await arrange();
  world.github.dirty = true;
  const first = await refusedTitleRead();
  assert.equal(first.retry, true, first.reason);
  assert.ok(first.reason.endsWith('. Call ready again.'), first.reason);
  world.github.dirty = false;

  const second = await world.ready();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
});

test('TC-card-for-checked-head-05 a card posted for a head that moved after the first read and whose move was refused is moved on the next ready with no check and no second card', async () => {
  world = await arrange();
  flipHead(C2);
  world.github.writesRefused = true;
  const first = await world.ready();
  world.github.writesRefused = false;
  assert.equal(first.retry, true, first.reason);
  assert.deepEqual(world.ran(), SIX_COMMANDS);
  assert.equal(world.service.state.cards.length, 1);
  world.forget();

  const second = await world.ready();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), []);
  assert.equal(world.service.state.cards.length, 1);
  assert.equal(world.github.board.get(ISSUE), 'Waiting for owner');
});
