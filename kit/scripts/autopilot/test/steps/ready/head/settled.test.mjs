import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { pullUrl } from '../../../support/fake-github.mjs';
import { BRANCH, ISSUE, PR } from '../support.mjs';
import { FOUR, PULL_HEAD, pushedWorld, short } from './support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-ready-checks-pull-head-01 ready with the worktree on the head of the pull request runs the four checks once and posts one card with no wait', async () => {
  world = await pushedWorld();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.ran(), FOUR);
  assert.deepEqual(world.sleeps, []);
  assert.deepEqual(world.service.state.cards.map(({ issue, pr }) => ({ issue, pr })), [{ issue: ISSUE, pr: PR }]);
});

test('TC-ready-checks-pull-head-01 ready --solo with the worktree on the head of the pull request runs the four checks once and moves the card with no wait', async () => {
  world = await pushedWorld();

  const result = await world.ready('--solo');

  assert.deepEqual(result, { ok: true, url: pullUrl(PR), row: true });
  assert.deepEqual(world.ran(), FOUR);
  assert.deepEqual(world.sleeps, []);
  assert.deepEqual(world.service.state.cards, []);
  assert.equal(world.column(), 'Waiting for owner');
});

test('TC-ready-checks-pull-head-05 ready reads the pull request again every 5 s until GitHub shows the pushed commit, then runs the four checks', async () => {
  world = await pushedWorld();
  const { behind, commit } = world.pushOneMore();
  world.showLate(behind, commit, 2);

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.sleeps, [5000, 5000]);
  assert.deepEqual(world.ran(), FOUR);
  assert.equal(world.service.state.cards.length, 1);
});

test('TC-ready-checks-pull-head-05 ready refuses after three more reads when GitHub still shows the head before the push', async () => {
  world = await pushedWorld();
  const { behind, commit } = world.pushOneMore();
  world.showLate(behind, commit, Infinity);

  const result = await world.ready();

  assert.deepEqual(result, {
    ok: false,
    reason: `The worktree ${world.worktree} is at ${short(commit)}, which origin/${BRANCH} holds, but GitHub still shows ${short(behind)} as ${PULL_HEAD}: call ready again in a minute.`,
  });
  assert.deepEqual(world.sleeps, [5000, 5000, 5000]);
  world.assertNothingRan();
});

test('ready does not wait for a late head of a pull request that is not open', async () => {
  world = await pushedWorld();
  world.pushOneMore();
  world.pull.state = 'CLOSED';

  const result = await world.ready();

  assert.deepEqual(result, { ok: false, reason: `Pull request #${PR} is not open.` });
  assert.deepEqual(world.sleeps, []);
  world.assertNothingRan();
});

test('ready refuses with no wait when the heads differ and git cannot fetch', async () => {
  world = await pushedWorld();
  const { behind, commit } = world.pushOneMore();
  world.github.failing.add('git fetch origin');

  const result = await world.ready();

  assert.deepEqual(result, { ok: false, reason: `The worktree ${world.worktree} is at ${short(commit)}, ahead of ${PULL_HEAD}, ${short(behind)}: run push ${ISSUE}, then call ready again.` });
  assert.deepEqual(world.sleeps, []);
  world.assertNothingRan();
});
