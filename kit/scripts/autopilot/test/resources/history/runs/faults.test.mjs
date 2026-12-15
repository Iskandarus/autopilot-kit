import { TEMP } from '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs, { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { runOne } from '../../../../checks/run.mjs';
import { formCheck } from '../../../../gates.mjs';
import { historyKey, openHistory } from '../../../../heavy/history/store.mjs';
import { main } from '../../../../resources/resources.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { readState } from '../../support.mjs';
import { runLines, runsByCheck } from '../lines.mjs';

const MINUTE = 60 * 1000;
const NOT_WRITTEN = /^resources history: a run was not written: E[A-Z]+ at .*resources-history\n$/;

/** A folder of the resources on the fake clock, with the waits of this process and its lines on stderr noted. */
function folder(t) {
  const dir = mkdtempSync(join(TEMP, 'run-faults-'));
  const pauses = [];
  const errors = [];
  t.mock.method(Atomics, 'wait', (array, index, value, ms) => {
    pauses.push(ms);
    return 'timed-out';
  });
  t.mock.method(process.stderr, 'write', (chunk) => errors.push(String(chunk)) > 0);
  return { dir, clock: fakeClock(), pauses, errors };
}

const passing = () => ({ ok: true, status: 0, timedOut: false, stdout: '', stderr: '', durationMs: 4000 });

test('TC-one-queue-one-history-03 the form check writes both its lines while a live process holds the lock of the queue, and waits for nothing', (t) => {
  const { dir, clock, pauses } = folder(t);
  writeFileSync(join(dir, 'resources-in-use.json.lock'), JSON.stringify({ pid: process.pid, nonce: '0123456789abcdef' }));
  const history = openHistory({ dir, now: clock.now });

  const ran = runOne(formCheck(dir), join(dir, 'form.log'), { runner: passing, history, now: clock.now });

  assert.equal(ran.failed, false);
  assert.deepEqual(runLines(dir).map(({ event, result }) => [event, result]), [['started', undefined], ['finished', 'passed']]);
  assert.deepEqual([pauses, clock.sleeps, clock.now()], [[], [], 0]);
});

test('TC-one-queue-one-history-03 a history folder that is a file stops no join, run or release, and the run says once why it was not written', async (t) => {
  const { dir, clock, errors } = folder(t);
  writeFileSync(join(dir, 'resources-history'), 'not a folder');
  const out = [];
  const child = new EventEmitter();
  const deps = { dir, watch: null, now: clock.now, sleep: clock.sleep, alive: () => true, out: (text) => out.push(text), err: () => {}, lower: () => {}, cwd: dir, history: openHistory({ dir, now: clock.now }), lessons: null };
  const launch = () => {
    setImmediate(() => child.emit('exit', 0));
    return child;
  };

  assert.equal(await main(['join', 'cpu', '--shared', '--holder', 'held', '--pid', String(process.pid), '--minutes', '5'], deps), 0);
  const { key } = JSON.parse(out[0]);
  assert.equal(await main(['run', 'cpu', '--shared', '--holder', 'runner', '--', 'node', 'x.mjs'], { ...deps, launch }), 0);
  assert.equal(await main(['release', '--key', key], deps), 0);

  assert.deepEqual(readState(dir), []);
  const runErrors = errors.filter((line) => line.includes('a run was not written'));
  assert.equal(runErrors.length, 2);
  for (const line of runErrors) assert.match(line, NOT_WRITTEN);
  assert.ok(errors.some((line) => /^resources history: a line of a place was not written: E[A-Z]+ at .*resources-history\n$/.test(line)), errors.join(''));
  assert.equal(readFileSync(join(dir, 'resources-history'), 'utf8'), 'not a folder');
});

test('TC-one-queue-one-history-03 broken lines of a month are passed over, the new lines stand on lines of their own and the limit is the configured one', (t) => {
  const { dir, clock } = folder(t);
  const month = join(dir, 'resources-history', '1970-01.jsonl');
  mkdirSync(join(dir, 'resources-history'));
  const broken = '{not json\n[1, 2]\n{"at":"1970-01-01T00:00:00.000Z","event":"fini';
  writeFileSync(month, broken);
  const check = { ...formCheck(dir), timeoutMs: 30 * MINUTE };
  const history = openHistory({ dir, now: clock.now });
  assert.equal(history.limit(check, 30 * MINUTE), 30 * MINUTE);

  runOne(check, join(dir, 'form.log'), { runner: passing, history, now: clock.now });

  const lines = readFileSync(month, 'utf8').split('\n');
  assert.equal(lines.slice(0, 3).join('\n'), broken);
  assert.deepEqual(lines.slice(3, 5).map((line) => JSON.parse(line).event), ['started', 'finished']);
  assert.equal(lines[5], '');
  assert.equal(openHistory({ dir, now: clock.now }).limit(check, 30 * MINUTE), 30 * MINUTE);
  assert.deepEqual(runsByCheck(dir)[historyKey(check)].map(({ outcome, ms }) => [outcome, ms]), [['passed', 4000]]);
  assert.equal(openHistory({ dir, now: clock.now }).claim(check, 30 * MINUTE), 1);
});

test('a busy month file drops a run line at its one attempt, and the run waits for nothing', (t) => {
  const { dir, clock, pauses, errors } = folder(t);
  const { now } = Date;
  t.mock.method(Date, 'now', () => now() + pauses.reduce((sum, ms) => sum + ms, 0));
  const open = fs.openSync;
  const { mock } = t.mock.method(fs, 'openSync', (file, flags, ...rest) => {
    if (String(file).endsWith('.jsonl') && flags === 'a') throw Object.assign(new Error('EBUSY: injected'), { code: 'EBUSY', path: file });
    return open(file, flags, ...rest);
  });
  syncBuiltinESMExports();
  t.after(() => {
    mock.restore();
    syncBuiltinESMExports();
  });

  const ran = runOne(formCheck(dir), join(dir, 'form.log'), { runner: passing, history: openHistory({ dir, now: clock.now }), now: clock.now });

  assert.equal(ran.failed, false);
  assert.deepEqual(pauses, []);
  const runErrors = errors.filter((line) => line.includes('a run was not written'));
  assert.equal(runErrors.length, 2);
  for (const line of runErrors) assert.match(line, /^resources history: a run was not written: EBUSY at .*1970-01\.jsonl\n$/);
});
