import { stateFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keep, openState, proveWritable, tryRead, updateState } from '../../../service/state.mjs';
import { LOCK_HELD, heldLock } from './held-lock.mjs';

const HALF = '{"posted": {';
const KEPT = { lastSeen: 41, posted: { 'card 7012 7205 head': true } };

test('a broken state file that cannot be set aside while the lock is held is told as unread and stays as it was', () => {
  const state = stateFolder(HALF);
  const lock = heldLock(state);
  lock.hold();

  const { unread } = tryRead(() => openState(state.stateDir, lock.clock));

  assert.match(unread, LOCK_HELD);
  assert.equal(state.text(), HALF);
  lock.release();
});

test('an error that is none of the state file passes through a read and a write', () => {
  const state = stateFolder();
  const fail = () => { throw new TypeError('no'); };

  assert.throws(() => tryRead(fail), TypeError);
  assert.throws(() => keep(() => updateState(state.stateDir, fail)), TypeError);
});

test('the proof that a mark can be kept changes nothing in the state and leaves the lock free', () => {
  const state = stateFolder(JSON.stringify(KEPT));

  proveWritable(state.stateDir);

  const { lastSeen, posted } = state.json();
  assert.deepEqual({ lastSeen, posted }, KEPT);
  assert.deepEqual(state.names(), ['service.json']);
});
