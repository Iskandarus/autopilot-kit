// The clock the service client and the owner wait read the time and sleep on; a test passes a fake one of the same shape.

import { setTimeout as sleepFor } from 'node:timers/promises';

/** `sleep(ms, signal)` resolves after `ms`, or rejects at once and clears its timer when `signal` aborts. */
export const realClock = Object.freeze({
  now: () => Date.now(),
  sleep: (ms, signal) => sleepFor(ms, undefined, { signal }),
});
