import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { LOCK_HELD, busyState, heldLock, undroppedLock } from '../../service/state/held-lock.mjs';
import { CHECKS, M, T2, arrange } from './support.mjs';

let world;
let lock;

beforeEach(async () => {
  world = await arrange();
  lock = heldLock(world.context);
  world.context.stateLock = lock.clock;
});

afterEach(() => world.close());

test('TC-mark-not-kept-04 baseline answers pass while the lock of the state is held, and the next start needs a baseline', async () => {
  world.merge(T2);
  lock.hold();

  const result = await world.baseline();

  assert.equal(result.ok, true);
  assert.equal(result.result, 'pass');
  assert.equal(result.sha, M);
  assert.match(result.stateNotKept, LOCK_HELD);
  assert.deepEqual(await world.start(), { baselineNeeded: true, sha: M });

  lock.release();
  const again = await world.baseline();

  assert.equal(again.result, 'pass');
  assert.equal('stateNotKept' in again, false);
  assert.deepEqual(await world.start(), { baselineNeeded: false, sha: M });
});

test('a red baseline that could not be kept answers fail and tells the owner only once it is kept', async () => {
  world.merge(T2);
  world.github.failing.add('flutter test');
  lock.hold();

  const result = await world.baseline();

  assert.equal(result.result, 'fail');
  assert.deepEqual(result.failures, ['flutter test']);
  assert.match(result.stateNotKept, LOCK_HELD);
  assert.deepEqual(world.service.state.notices, []);

  lock.release();
  const again = await world.baseline();

  assert.equal(again.result, 'fail');
  assert.equal('stateNotKept' in again, false);
  assert.equal(world.service.state.notices.length, 1);
});

test('a red baseline that was kept is told to the owner once though its lock could not be removed', async (t) => {
  world.merge(T2);
  world.github.failing.add('flutter test');
  undroppedLock(t, world.context);

  const result = await world.baseline();

  assert.equal(result.result, 'fail');
  assert.equal('stateNotKept' in result, false);
  assert.equal(world.service.state.notices.length, 1);

  await world.baseline();

  assert.equal(world.service.state.notices.length, 1);
});

test('baseline runs no check while the state file cannot be read', async (t) => {
  world.merge(T2);
  busyState(t, world.context);

  const result = await world.baseline();

  assert.equal(result.ok, false);
  assert.equal(result.result, 'refused');
  assert.match(result.reason, /service\.json could not be used: EBUSY/);
  assert.deepEqual(world.ran(), []);
});

test('a passed gate that could not be kept says so, and main needs a baseline after the merge', async () => {
  lock.hold();

  const result = await world.solo();

  assert.equal(result.ok, true);
  assert.match(result.stateNotKept, LOCK_HELD);
  assert.deepEqual(world.ran(), CHECKS);
  world.merge();
  assert.deepEqual(await world.start(), { baselineNeeded: true, sha: M });
});
