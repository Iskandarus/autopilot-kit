import { C1, C2, T1, otherWriter, stateClock, stateFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { keepGate, markPosted, setHandedOverFrom } from '../../../service/state.mjs';

const WRITER = join(import.meta.dirname, 'mark-posts.mjs');
const POSTS = 20;
const OLDER = { lastSeen: 41, limitsWarned: {}, handedOver: { 7012: 'test' }, posted: { 'question 7011 q1': true }, mainFolderTask: { issue: 7010, branch: 'core/a' }, futureMark: 1 };
const FIRST = `card 7013 7206 ${C2}`;
const SECOND = `card 7012 7205 ${C1}`;
const GATE = { configHash: 'a', issue: 7012, pr: 7205, head: C1, checks: [{ name: 'links', command: 'node scripts/links.mjs' }] };

const secondMarks = [
  { name: 'a post', mark: (stateDir, clock) => markPosted(stateDir, SECOND, {}, clock), kept: { posted: { ...OLDER.posted, [FIRST]: true, [SECOND]: true } } },
  { name: 'a gate', mark: (stateDir, clock) => keepGate(stateDir, T1, GATE, clock), kept: { gates: { [T1]: GATE } } },
  { name: 'a column handed over', mark: (stateDir, clock) => setHandedOverFrom(stateDir, 7014, 'todo', clock), kept: { handedOver: { 7012: 'test', 7014: 'todo' } } },
];

for (const { name, mark, kept } of secondMarks) {
  test(`TC-state-file-lock-01 ${name} marked while another writer holds the file keeps both marks and every older value`, () => {
    const state = stateFolder(JSON.stringify(OLDER));
    const write = otherWriter(state);
    const clock = stateClock((waits) => {
      if (waits === 1) write((data) => { data.posted[FIRST] = true; });
    });

    mark(state.stateDir, clock);

    assert.deepEqual(state.json(), { ...OLDER, checked: {}, posted: { ...OLDER.posted, [FIRST]: true }, ...kept });
    assert.deepEqual(state.names(), ['service.json']);
  });
}

function startWriter(stateDir, name) {
  const child = spawn(process.execPath, [WRITER, stateDir, name, String(POSTS)], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const errors = [];
  child.stderr.on('data', (chunk) => errors.push(chunk));
  return { child, ready: once(child.stdout, 'data'), ended: once(child, 'close').then(([code]) => ({ code, errors: errors.join('') })) };
}

test('TC-state-file-lock-02 two processes that mark 20 posts each at once keep all 40', async () => {
  const state = stateFolder();
  const writers = ['a', 'b'].map((name) => startWriter(state.stateDir, name));
  await Promise.all(writers.map(({ ready }) => ready));
  for (const { child } of writers) child.stdin.write('go\n');

  const ends = await Promise.all(writers.map(({ ended }) => ended));

  assert.deepEqual(ends, [{ code: 0, errors: '' }, { code: 0, errors: '' }]);
  const expected = ['a', 'b'].flatMap((name) => Array.from({ length: POSTS }, (_, index) => `${name} ${index}`));
  assert.deepEqual(Object.keys(state.json().posted).sort(), expected.sort());
  assert.deepEqual(state.names(), ['service.json']);
});

test('TC-state-file-lock-02 a lock left by a process that has exited holds no writer', () => {
  const state = stateFolder();
  const { pid } = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
  writeFileSync(`${state.file}.lock`, JSON.stringify({ pid, nonce: '0123456789abcdef' }));
  const clock = stateClock();

  markPosted(state.stateDir, SECOND, {}, clock);

  assert.equal(state.json().posted[SECOND], true);
  assert.equal(clock.passed(), 0);
  assert.deepEqual(state.names(), ['service.json']);
});

test('a first mark makes the folder of the state', () => {
  const state = stateFolder();
  rmSync(state.stateDir, { recursive: true });

  markPosted(state.stateDir, SECOND);

  assert.deepEqual(state.json(), { lastSeen: 0, limitsWarned: {}, handedOver: {}, posted: { [SECOND]: true }, checked: {} });
});
