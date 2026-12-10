import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_PROGRESS_MS, until } from './wait.mjs';

test('TC-load-proof-tests-03 a wait that sees no change of a file or a request rejects once 60 s of fake time pass, with no real time spent', async () => {
  let time = 0;
  const options = { now: () => time, sleep: async () => { time += 1000; }, progress: () => 'same' };

  await assert.rejects(until(() => false, 'the relay to end', options), { message: 'Timed out waiting for the relay to end.' });

  assert.equal(NO_PROGRESS_MS, 60000);
  assert.equal(time, 61000);
});
