import { MINUTE, fakeChild, stores, until } from './support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { historyKey } from '../../../heavy/history/store.mjs';
import { recorderOf } from '../../../heavy/run/record.mjs';
import { runQueued } from '../../../resources/run.mjs';

const check = { name: 'node --test', command: 'node', args: ['--test'], timeoutMs: 30 * MINUTE };
const place = { resource: 'cpu', exclusive: true, holder: 'limited', what: 'a check', minutes: 40, pid: process.pid };
const releasedAs = (dir) => readFileSync(join(dir, 'resources-history.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((line) => line.event === 'ended').map((line) => line.outcome);

function setup(overrides = {}) {
  const fake = fakeChild(overrides);
  const parts = stores();
  const err = [];
  const deps = { queue: parts.queue, launch: fake.launch, endTree: fake.endTree, err: (text) => err.push(text) };
  const options = { place, command: 'node', args: ['--test'], limitMs: 35 * MINUTE, onEnd: recorderOf({ check, history: parts.history, lessons: parts.lessons, limitMs: 35 * MINUTE }) };
  return { ...fake, ...parts, deps, options, err, dir: join(parts.folder, 'queue') };
}

test('TC-queued-run-limit-01 a run that ends by itself before its limit answers its own code, is released done and is not ended', async () => {
  const run = setup();
  const running = runQueued(run.options, run.deps);
  await until(() => run.clock.now() >= 28 * MINUTE, 'the clock passing 28 minutes');
  run.child.emit('exit', 0);
  assert.equal(await running, 0);
  assert.deepEqual(run.ended, []);
  assert.deepEqual(releasedAs(run.dir), ['done']);
  const [entry, ...rest] = JSON.parse(readFileSync(join(run.folder, 'history.json'), 'utf8'))[historyKey(check)];
  assert.deepEqual([entry.outcome, rest.length], ['passed', 0]);
  assert.ok(entry.ms >= 28 * MINUTE && entry.ms <= 29 * MINUTE, String(entry.ms));
});

test('TC-queued-run-limit-02 a run past its limit has its tree ended once, answers 124, is released failed and records a timeout', async () => {
  const run = setup({ pid: 777 });
  const code = await runQueued(run.options, run.deps);
  assert.equal(code, 124);
  assert.deepEqual(run.ended, [777]);
  assert.deepEqual(releasedAs(run.dir), ['failed']);
  assert.deepEqual(run.queue.list(), []);
  const [entry] = JSON.parse(readFileSync(join(run.folder, 'history.json'), 'utf8'))[historyKey(check)];
  assert.equal(entry.outcome, 'timedOut');
  assert.deepEqual(run.lessons.list().map((lesson) => [lesson.kind, lesson.check, lesson.count]), [['timeout', 'node --test', 1]]);
  assert.equal(run.clock.now(), 35 * MINUTE);
  assert.ok(run.err.some((text) => text.includes('ended after 35 min (limit 35 min)')), run.err.join('\n'));
});

test('a launch error and a run that fails by its code release the place failed', async () => {
  const run = setup();
  const failing = runQueued(run.options, run.deps);
  await until(() => run.clock.now() >= MINUTE, 'one heartbeat');
  run.child.emit('exit', 3);
  assert.equal(await failing, 3);
  const broken = setup();
  await assert.rejects(runQueued(broken.options, { ...broken.deps, launch: () => { throw new Error('no such program'); } }), /no such program/);
  assert.deepEqual([releasedAs(run.dir), releasedAs(broken.dir)], [['failed'], ['failed']]);
});

test('a record that throws still releases the place', async () => {
  const run = setup();
  const running = runQueued({ ...run.options, onEnd: () => { throw new Error('disk full'); } }, run.deps);
  await until(() => run.clock.now() >= MINUTE, 'one heartbeat');
  run.child.emit('exit', 0);
  assert.equal(await running, 0);
  assert.deepEqual(releasedAs(run.dir), ['done']);
});

test('an endTree that throws at the limit still releases the place failed', async () => {
  const run = setup();
  const code = runQueued(run.options, { ...run.deps, endTree: () => { setImmediate(() => run.child.emit('exit', 1)); throw new Error('taskkill missing'); } });
  assert.equal(await code, 124);
  assert.deepEqual(releasedAs(run.dir), ['failed']);
});

test('an endTree that throws at the limit with a child that stays alive releases failed after one more tick and says so', async () => {
  const run = setup({ pid: 555 });
  const code = await runQueued(run.options, { ...run.deps, endTree: () => { throw new Error('taskkill missing'); } });
  assert.equal(code, 124);
  assert.deepEqual(releasedAs(run.dir), ['failed']);
  assert.deepEqual(run.queue.list(), []);
  assert.equal(run.clock.now(), 36 * MINUTE);
  assert.ok(run.err.some((text) => text.includes('the tree of 555 could not be ended')), run.err.join('\n'));
});

test('a multibyte character split across two output chunks reaches the recorder whole', async () => {
  const run = setup();
  const seen = [];
  const running = runQueued({ ...run.options, onEnd: ({ output }) => seen.push(output.stdout) }, run.deps);
  const bytes = Buffer.from('caf\u00e9');
  await until(() => run.child.stdout.listenerCount('data') > 0, 'the output being read');
  run.child.stdout.emit('data', bytes.subarray(0, 4));
  run.child.stdout.emit('data', bytes.subarray(4));
  await until(() => run.clock.now() >= MINUTE, 'one heartbeat');
  run.child.emit('exit', 0);
  await running;
  assert.deepEqual(seen, ['caf\u00e9']);
});
