import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { RELAY_TEST_FILES, WORKER, coreCount, failedTests, startLoad, testArguments, withLoad } from './loader.mjs';

const fakeWorkers = () => {
  const spawned = [];
  const spawnOne = () => {
    const worker = Object.assign(new EventEmitter(), { killed: false, kill() { this.killed = true; setImmediate(() => this.emit('exit', null)); } });
    spawned.push(worker);
    return worker;
  };
  return { spawned, spawnOne };
};

test('TC-relay-tests-under-load-06 the loader starts one worker per core and stops them all', async () => {
  const { spawned, spawnOne } = fakeWorkers();

  const load = startLoad(coreCount(), spawnOne);
  assert.equal(spawned.length, coreCount());
  assert.ok(spawned.every((worker) => !worker.killed));
  await load.stop();

  assert.ok(spawned.every((worker) => worker.killed));
});

test('TC-relay-tests-under-load-06 the loader is stopped when the work fails', async () => {
  const { spawned, spawnOne } = fakeWorkers();

  await assert.rejects(withLoad(async () => { throw new Error('the tests broke'); }, { count: 3, spawnOne }), { message: 'the tests broke' });

  assert.equal(spawned.length, 3);
  assert.ok(spawned.every((worker) => worker.killed));
});

test('TC-relay-tests-under-load-06 the argument list names the test runner flag and existing relay test files, and the summary parses', () => {
  const args = testArguments();

  assert.equal(args[0], '--test');
  assert.deepEqual(args.slice(1), RELAY_TEST_FILES);
  assert.ok(RELAY_TEST_FILES.every((file) => existsSync(file)), 'a relay test file of the check is missing');
  assert.ok(existsSync(WORKER));
  assert.equal(failedTests('2139 tests 32\n2139 pass 32\n2139 fail 0\n'), 0);
  assert.equal(failedTests('2139 fail 2\n'), 2);
  assert.ok(Number.isNaN(failedTests('no summary')));
});
