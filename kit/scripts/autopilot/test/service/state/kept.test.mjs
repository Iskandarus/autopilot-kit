import { failure, replaceFs, stateFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keep, markPosted, openState, proveWritable, tryRead, updateState } from '../../../service/state.mjs';
import { LOCK_HELD, heldLock, undroppedLock } from './held-lock.mjs';

const QUESTION = 'question 7012 abc';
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

test('the reason names the path of the state file once, so a deep folder does not push its end out of a short report', () => {
  const state = stateFolder();
  const lock = heldLock(state);
  lock.hold();

  const { stateNotKept } = keep(() => updateState(state.stateDir, () => {}, lock.clock));

  assert.equal(stateNotKept.split(state.stateDir).length - 1, 1);
  assert.match(stateNotKept, LOCK_HELD);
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

test('a mark that is written counts as kept when only its lock cannot be removed', (t) => {
  const state = stateFolder(JSON.stringify(KEPT));
  undroppedLock(t, state);

  const kept = keep(() => markPosted(state.stateDir, QUESTION));

  assert.deepEqual(kept, {});
  assert.deepEqual(state.json().posted, { ...KEPT.posted, [QUESTION]: true });
  assert.equal(console.warn.mock.calls.length, 1);
  assert.match(console.warn.mock.calls[0].arguments[0], /service\.json\.lock could not be removed: EIO.*What was written holds/);
});

test('a mark that could not be written is not told as written when its lock cannot be removed either', (t) => {
  const state = stateFolder(JSON.stringify(KEPT));
  undroppedLock(t, state);
  replaceFs(t, 'renameSync', (original) => (from, to) => {
    if (to === state.file) throw failure('EIO');
    return original(from, to);
  });

  const { stateNotKept } = keep(() => markPosted(state.stateDir, QUESTION));

  assert.match(stateNotKept, /service\.json could not be used: EIO/);
  assert.deepEqual(state.json(), KEPT);
  assert.equal(console.warn.mock.calls.length, 1);
  assert.match(console.warn.mock.calls[0].arguments[0], /service\.json\.lock could not be removed: EIO/);
  assert.doesNotMatch(console.warn.mock.calls[0].arguments[0], /What was written holds/);
});

test('the proof that a mark can be kept fails when its lock cannot be removed', (t) => {
  const state = stateFolder(JSON.stringify(KEPT));
  undroppedLock(t, state);

  const { stateNotKept } = keep(() => proveWritable(state.stateDir));

  assert.match(stateNotKept, /service\.json could not be used: EIO/);
});
