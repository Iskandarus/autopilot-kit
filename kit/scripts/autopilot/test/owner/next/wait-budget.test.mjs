import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { takeLock } from '../../../resources/store.mjs';
import { withWaitBudget } from '../../../service/state/wait-budget.mjs';
import { replaceFs, stateFolder } from '../../service/state/support.mjs';

const LOOK_MS = 4000;
const PAUSE_MS = 1000;
const HALF_OF_A_STEP_MS = 300_000;
const OTHER_WORK_MS = 600_000;
const LET_GO_AFTER_MS = 30_000;
const STILL_HELD = /was still held after 75 s/;
const SPENT = /this step has waited 240 s in all/;

/** A lock others hold on a clock that moves by every look at the lock as well as by every pause, with the `context` of a step that waits for it. */
function slowLock(t) {
  const lock = `${stateFolder().file}.lock`;
  const start = Date.now();
  let time = start;
  let letGoAt = Infinity;
  let held = false;
  const move = (ms) => {
    time += ms;
    if (!held) return;
    if (time >= letGoAt) {
      fs.unlinkSync(lock);
      held = false;
    } else fs.utimesSync(lock, time / 1000, time / 1000);
  };
  replaceFs(t, 'readFileSync', (original) => (path, ...rest) => {
    const text = original(path, ...rest);
    if (path === lock) move(LOOK_MS);
    return text;
  });
  return {
    lock,
    context: withWaitBudget({ stateLock: { now: () => time, wait: () => move(PAUSE_MS) } }),
    passed: () => time - start,
    move,
    hold({ letGoAfter = Infinity } = {}) {
      letGoAt = time + letGoAfter;
      fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, nonce: '0123456789abcdef' }));
      held = true;
      move(0);
    },
  };
}

test('a wait costs what it really takes, the looks at the lock between its pauses included', (t) => {
  const { lock, context, passed, hold } = slowLock(t);
  hold();
  let waits = 0;

  while (context.canWait()) {
    assert.throws(() => takeLock(lock, context.stateLock), STILL_HELD);
    waits += 1;
  }
  assert.equal(waits, 3);
  assert.throws(() => takeLock(lock, context.stateLock), SPENT);
  assert.ok(passed() < HALF_OF_A_STEP_MS, `waited ${passed()} ms`);
});

test('the other work of a step between two waits for a lock costs nothing', (t) => {
  const { lock, context, passed, move, hold } = slowLock(t);
  hold({ letGoAfter: LET_GO_AFTER_MS });
  takeLock(lock, context.stateLock);
  fs.unlinkSync(lock);
  move(OTHER_WORK_MS);
  hold();

  for (const fits of [true, true, false]) {
    assert.equal(context.canWait(), fits);
    if (fits) assert.throws(() => takeLock(lock, context.stateLock), STILL_HELD);
  }
  assert.throws(() => takeLock(lock, context.stateLock), SPENT);

  const waited = passed() - OTHER_WORK_MS;
  assert.ok(waited >= 240_000 && waited < HALF_OF_A_STEP_MS, `waited ${waited} ms`);
});
