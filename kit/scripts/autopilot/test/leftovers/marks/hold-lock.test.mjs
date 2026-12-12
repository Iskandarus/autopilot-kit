import { LEDGER, holdLock, seed } from './support.mjs';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { test } from 'node:test';

const LIVE_LOCK_STALE_MS = 60000;
const WAITS = 30;

test('TC-leftovers-marks-03 the held lock never ages to the stale limit of a live owner however long the fake clock runs', () => {
  seed([]);
  const context = { ledgerLock: {} };
  const release = holdLock(context);
  try {
    for (let wait = 0; wait < WAITS; wait += 1) {
      const age = context.ledgerLock.now() - statSync(`${LEDGER}.lock`).mtimeMs;
      assert.ok(age < LIVE_LOCK_STALE_MS, `after ${wait} waits the lock is ${age} ms old`);
      context.ledgerLock.wait();
    }
  } finally {
    release();
  }
});
