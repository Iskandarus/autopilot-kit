import { C1, C2, failure, replaceFs, stateClock, stateFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markPosted, updateState } from '../../../service/state.mjs';

const POST = `card 7012 7205 ${C1}`;
const OTHER = `card 7013 7206 ${C2}`;
const OLD = { lastSeen: 41, posted: { [POST]: true } };
const FAILED_TRIES = 2;
const WINDOW_MS = 3000;

/** Lets the rename over the state file fail with `code` for the first `fails` tries and reads the file at each. */
function failingRename(t, state, code, fails) {
  const seen = [];
  replaceFs(t, 'renameSync', (original) => (from, to) => {
    if (to !== state.file) return original(from, to);
    seen.push(state.json());
    if (seen.length <= fails) throw failure(code);
    return original(from, to);
  });
  return seen;
}

for (const code of ['EPERM', 'EBUSY']) {
  test(`TC-state-file-lock-05 a rename that answers ${code} twice and then works keeps the mark`, (t) => {
    const state = stateFolder(JSON.stringify(OLD));
    const seen = failingRename(t, state, code, FAILED_TRIES);

    markPosted(state.stateDir, OTHER, {}, stateClock());

    assert.deepEqual(state.json().posted, { [POST]: true, [OTHER]: true });
    assert.deepEqual(seen, Array(FAILED_TRIES + 1).fill(OLD));
    assert.deepEqual(state.names(), ['service.json']);
  });

  test(`TC-state-file-lock-05 a rename that answers ${code} for over 3 s throws it and leaves the file as it was`, (t) => {
    const before = JSON.stringify(OLD);
    const state = stateFolder(before);
    const seen = failingRename(t, state, code, Infinity);
    const clock = stateClock();

    assert.throws(() => markPosted(state.stateDir, OTHER, {}, clock), { code });

    assert.ok(clock.passed() >= WINDOW_MS, `${clock.passed()} ms`);
    assert.equal(state.text(), before);
    assert.ok(seen.length > 1);
    assert.deepEqual(seen, Array(seen.length).fill(OLD));
    assert.deepEqual(state.names(), ['service.json']);
  });
}

test('a change that throws leaves the file as it was and the lock free', () => {
  const before = JSON.stringify(OLD);
  const state = stateFolder(before);

  assert.throws(() => updateState(state.stateDir, () => { throw new Error('no'); }), /^Error: no$/);

  assert.equal(state.text(), before);
  assert.deepEqual(state.names(), ['service.json']);
});
