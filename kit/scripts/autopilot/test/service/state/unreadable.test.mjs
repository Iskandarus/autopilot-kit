import { C1, C2, failure, otherWriter, replaceFs, stateClock, stateFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { coveringGate } from '../../../checks/covers.mjs';
import { markPosted, wasPosted } from '../../../service/state.mjs';

const POST = `card 7012 7205 ${C1}`;
const OTHER = `card 7013 7206 ${C2}`;
const WHOLE = JSON.stringify({ posted: { [POST]: true }, baselineGreen: C1 });
const HALF = '{"posted": {';
const FAILED_TRIES = 2;
const WINDOW_MS = 3000;

function failingReads(t, file, codeOf) {
  let reads = 0;
  replaceFs(t, 'readFileSync', (original) => (path, ...rest) => {
    if (path !== file) return original(path, ...rest);
    reads += 1;
    const code = codeOf(reads);
    if (code) throw failure(code);
    return original(path, ...rest);
  });
  return { again: () => { reads = 0; } };
}

const busyFor = (code) => (t, { file }) => {
  const reads = failingReads(t, file, (read) => (read <= FAILED_TRIES ? code : null));
  return () => {
    reads.again();
    return stateClock();
  };
};

const halfWritten = (text) => (t, { file }) => () => {
  const whole = readFileSync(file, 'utf8');
  writeFileSync(file, text);
  return stateClock((waits) => {
    if (waits === FAILED_TRIES) writeFileSync(file, whole);
  });
};

for (const { name, spoil } of [
  { name: 'answers EBUSY', spoil: busyFor('EBUSY') },
  { name: 'answers EPERM', spoil: busyFor('EPERM') },
  { name: 'is empty', spoil: halfWritten('') },
  { name: 'is half written', spoil: halfWritten(HALF) },
]) {
  test(`TC-state-file-lock-03 a state file that ${name} for the first two tries loses nothing`, (t) => {
    const state = stateFolder(WHOLE);
    const unreadable = spoil(t, state);
    const warned = t.mock.method(console, 'warn', () => {});

    assert.equal(wasPosted(state.stateDir, POST, unreadable()), true);
    markPosted(state.stateDir, OTHER, {}, unreadable());

    const { posted, baselineGreen } = state.json();
    assert.deepEqual(posted, { [POST]: true, [OTHER]: true });
    assert.equal(baselineGreen, C1);
    assert.deepEqual(state.names(), ['service.json']);
    assert.equal(warned.mock.callCount(), 0);
  });
}

for (const { text, waits } of [{ text: HALF, waits: true }, { text: '[]', waits: false }]) {
  test(`TC-state-file-lock-04 a state file that stays ${text} is set aside ${waits ? 'after 3 s' : 'with no wait'} and the mark starts a new one`, (t) => {
    const state = stateFolder(text);
    const warned = t.mock.method(console, 'warn', () => {});
    const clock = stateClock();

    markPosted(state.stateDir, OTHER, {}, clock);

    assert.equal(readFileSync(`${state.file}.broken`, 'utf8'), text);
    assert.deepEqual(state.json(), { lastSeen: 0, limitsWarned: {}, handedOver: {}, posted: { [OTHER]: true }, checked: {} });
    assert.deepEqual(state.names(), ['service.json', 'service.json.broken']);
    assert.equal(warned.mock.callCount(), 1);
    assert.match(warned.mock.calls[0].arguments[0], /service\.json\.broken/);
    if (waits) assert.ok(clock.passed() >= WINDOW_MS, `${clock.passed()} ms`);
    else assert.equal(clock.passed(), 0);
  });
}

test('a lookup sets no file aside that another writer has replaced by the time it holds the lock', (t) => {
  const state = stateFolder(WHOLE);
  const write = otherWriter(state);
  writeFileSync(state.file, '[]');
  const warned = t.mock.method(console, 'warn', () => {});
  const clock = stateClock((waits) => {
    if (waits === 1) write(() => {});
  });

  assert.equal(wasPosted(state.stateDir, POST, clock), true);

  assert.deepEqual(state.names(), ['service.json']);
  assert.equal(warned.mock.callCount(), 0);
});

test('a lookup of a file that cannot be read for over 3 s throws its code and no gate covers a commit then', (t) => {
  const state = stateFolder(WHOLE);
  failingReads(t, state.file, () => 'EPERM');

  assert.throws(() => wasPosted(state.stateDir, POST, stateClock()), { code: 'EPERM' });
  assert.equal(coveringGate({ root: state.stateDir, stateDir: state.stateDir, stateLock: stateClock() }, C1), null);

  assert.deepEqual(state.names(), ['service.json']);
});
