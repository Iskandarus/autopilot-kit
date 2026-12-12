import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { LINES, UNREADABLE, restoreWorld, stoppedWith } from './support.mjs';

afterEach(restoreWorld);

const LINE = LINES[120];

test('TC-entrypoint-failure-05 (a) an empty first read and a second read with the line answers refused after one wait of 5000', async () => {
  const run = await stoppedWith(120, [[], [LINE]]);

  assert.deepEqual([run.answer.result, run.answer.reason], ['refused', LINE]);
  assert.deepEqual(run.waits, [5000]);
  assert.equal(run.reads, 2);
});

test('TC-entrypoint-failure-05 (b) a first read that fails on page 2 and a whole second read answers refused', async () => {
  const run = await stoppedWith(120, ['page2', [LINE]]);

  assert.deepEqual([run.answer.result, run.answer.reason], ['refused', LINE]);
  assert.deepEqual(run.waits, [5000]);
  assert.equal(run.text.includes('could not be read'), false);
});

test('TC-entrypoint-failure-05 (c) a log empty in all 3 reads answers refused as unreadable, after waits of 5000 and 10000', async () => {
  const run = await stoppedWith(120, [[]]);

  assert.deepEqual([run.answer.ok, run.answer.result, run.answer.exitCode, run.answer.reason], [false, 'refused', null, UNREADABLE(120)]);
  assert.deepEqual(run.waits, [5000, 10000]);
  assert.equal(run.reads, 3);
  assert.ok(run.text.includes('(the log of the task is empty)'));
  assert.ok(run.text.includes(`=> pytest -q refused: ${UNREADABLE(120)}`));
});

test('TC-entrypoint-failure-05 (d) a log that fails in all 3 reads answers refused as unreadable', async () => {
  const run = await stoppedWith(120, ['fail']);

  assert.deepEqual([run.answer.result, run.answer.exitCode, run.answer.reason], ['refused', null, UNREADABLE(120)]);
  assert.deepEqual(run.waits, [5000, 10000]);
  assert.equal(run.reads, 3);
  assert.ok(run.text.includes('(the log of the task could not be read'));
});

test('a log read whole with other output and then unreadable is the command\'s', async () => {
  const run = await stoppedWith(121, [['collected 12 items'], 'fail']);

  assert.deepEqual([run.answer.result, run.answer.exitCode], ['fail', 121]);
});
