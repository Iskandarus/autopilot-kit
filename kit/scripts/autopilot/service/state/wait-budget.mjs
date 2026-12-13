// One budget for every wait for a lock a step makes: the clocks of its locks charge the same sum, so many writes under held locks stay well inside the time a step is given.

import { pause } from '../../resources/history/files.mjs';
import { LOCK_WAIT_MS } from '../../resources/store.mjs';

export const STEP_WAITS_MS = 240_000;

/** The `context` with its `stateLock` and `ledgerLock` on one budget, past which a wait throws, and `canWait()`, true while a whole wait for a lock still fits. */
export function withWaitBudget(context) {
  let left = STEP_WAITS_MS;
  const budgeted = ({ now = Date.now, wait = pause, ...rest } = {}) => ({
    ...rest,
    now,
    wait(ms) {
      if (left <= 0) throw new Error(`this step has waited ${STEP_WAITS_MS / 1000} s in all for files that others held, and waits no more`);
      const from = now();
      wait(ms);
      left -= Math.max(0, now() - from);
    },
  });
  return { ...context, stateLock: budgeted(context.stateLock), ledgerLock: budgeted(context.ledgerLock), canWait: () => left >= LOCK_WAIT_MS };
}
