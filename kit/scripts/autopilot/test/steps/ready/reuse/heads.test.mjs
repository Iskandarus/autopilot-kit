import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { C1, C2, C4, HOLDER, ISSUE, PR, SIX_COMMANDS, T1, arrange } from '../support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const TITLE_READ = `gh api repos/{owner}/{repo}/issues/${ISSUE}`;

/** Refuses the issue read after the body gate, the one that gives the card its URL and title. */
const refuseTitleRead = (github) => {
  github.restFailures[TITLE_READ] = [null, `refused by the test: ${TITLE_READ}`];
};

const liftTitleRefusal = (github) => {
  delete github.restFailures[TITLE_READ];
};

let world;

afterEach(() => world?.service.close());

/** Makes the head of pull request 7205 answer C1 on its first read from now and `moved` after it. */
function flipHead(moved) {
  let reads = 0;
  Object.defineProperty(world.github.pulls[PR], 'head', { configurable: true, get: () => (reads++ === 0 ? C1 : moved) });
}

function steadyHead(head) {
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
