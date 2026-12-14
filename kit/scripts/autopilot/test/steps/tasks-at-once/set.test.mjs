import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { steps } from '../../../skill.mjs';
import { heldLock } from '../../service/state/held-lock.mjs';
import { BEGUN, BRANCH, arrange, begun, row } from './support.mjs';

const FOUR = [row(7001, 'progress'), row(7002, 'review'), row(7003, 'test'), row(7004, 'readytest')];
const USAGE = 'Use a whole number above 0, or reset.';

let service;
let restore = null;

afterEach(async () => {
  if (restore) useConfig(restore);
  restore = null;
  await service.close();
});

const setIn = (context, ...args) => steps['tasks-at-once'](context, args);
const kept = ({ stateDir }) => JSON.parse(readFileSync(join(stateDir, 'service.json'), 'utf8')).tasksAtOnce;
const configured = (atOnce) => { restore = useConfig({ ...config(), tasks: { atOnce } }); };

async function arranged(rows = [...FOUR, begun], folder = mainFolder()) {
  const made = await arrange(rows, { folder });
  ({ service } = made);
  return made;
}

test('TC-tasks-at-once-04 tasks-at-once 5 is kept in the run state and goes by in another session', async () => {
  const { context, folder } = await arranged();

  const set = await setIn(context, '5');

  assert.deepEqual(set, { ok: true, atOnce: 5, source: 'set', configured: 3 });
  assert.equal(kept(context), 5);
  assert.deepEqual(await setIn(context), set);
  const other = { ...folder, service: service.client() };
  const next = await steps.next(other);
  assert.deepEqual(next.places, { atOnce: 5, source: 'set', held: 4, free: 1 });
  assert.equal((await steps.begin(other, [String(BEGUN), BRANCH])).ok, true);
});

test('TC-tasks-at-once-04 a number below the tasks at work moves no card', async () => {
  const { context, github } = await arranged();
  const before = [...github.board];

  const set = await setIn(context, '2');

  assert.equal(set.atOnce, 2);
  assert.deepEqual([...github.board], before);
  assert.deepEqual(service.state.rows.map(({ status }) => status), ['progress', 'review', 'test', 'readytest', 'todo']);
});

test('TC-tasks-at-once-04 reset goes back to the configured number, drops the key and refuses begin again', async () => {
  const { context } = await arranged();
  await setIn(context, '5');

  const reset = await setIn(context, 'reset');

  assert.deepEqual(reset, { ok: true, atOnce: 3, source: 'configuration', configured: 3 });
  assert.equal(Object.hasOwn(JSON.parse(readFileSync(join(context.stateDir, 'service.json'), 'utf8')), 'tasksAtOnce'), false);
  assert.equal((await steps.begin(context, [String(BEGUN), BRANCH])).full, true);
});

test('TC-tasks-at-once-04 under a configuration of 5 the answer says so and the set number keeps its configured one', async () => {
  const { context } = await arranged();
  configured(5);

  assert.deepEqual(await setIn(context), { ok: true, atOnce: 5, source: 'configuration', configured: 5 });
  assert.deepEqual(await setIn(context, '2'), { ok: true, atOnce: 2, source: 'set', configured: 5 });
});

for (const args of [['0'], ['-1'], ['2.5'], ['05'], ['abc'], ['3', '4'], ['reset', '3']]) {
  test(`TC-tasks-at-once-06 tasks-at-once ${args.join(' ')} is refused and the file holds 5`, async () => {
    const { context } = await arranged([]);
    await setIn(context, '5');

    const result = await setIn(context, ...args);

    assert.deepEqual(result, { ok: false, reason: USAGE });
    assert.equal(kept(context), 5);
  });
}

test('TC-tasks-at-once-06 with the lock of the state file held the number is not kept, and the same call with the lock free sets it', async () => {
  const folder = mainFolder();
  const lock = heldLock(folder);
  const { context } = await arranged([], folder);
  const locked = { ...context, stateLock: lock.clock };
  await setIn(locked, '5');
  lock.hold();

  const refused = await setIn(locked, '7');
  lock.release();

  assert.equal(refused.ok, false);
  assert.equal(refused.retry, true);
  assert.match(refused.reason, /^The number of tasks at once was not kept: /);
  assert.equal(kept(context), 5);
  assert.equal((await setIn(locked, '7')).atOnce, 7);
  assert.equal(kept(context), 7);
});
