// A place in the machine's cpu queue for a gate's local run: whether a parent process holds one already, and one taken, kept alive by a heartbeat and given back, at once after a run made in it.

import { HEARTBEAT_MS, PLACE_VARIABLE, keepAlive } from '../../resources/run.mjs';

const MINUTE_MS = 60 * 1000;

/** True when a process above this one holds a cpu place of `queue`, as its parent or as the `resources run` whose key `env` carries, so a place of its own would wait behind it forever. */
export function heldByParent(queue, env = process.env) {
  const key = env[PLACE_VARIABLE];
  return queue.list().some((row) => row.resource === 'cpu' && row.state === 'holding' && (row.pid === process.ppid || (Boolean(key) && row.key === key)));
}

/** Joins the queue with `place` and keeps it alive; answers `{ end(outcome) }` that gives it back as `done`, `failed` or `stopped`. Throws when the queue gives no place or `signal` aborts the wait for it. */
export async function takePlace(queue, place, { signal } = {}) {
  const held = await queue.join(place, { signal });
  const beating = new AbortController();
  const beat = keepAlive(queue, held, { heartbeatMs: Math.min(HEARTBEAT_MS, (place.minutes * MINUTE_MS) / 2), signal: beating.signal });
  return {
    async end(outcome) {
      beating.abort();
      await beat;
      try {
        queue.release(held.key, outcome);
      } catch {}
    },
  };
}

/** Runs `run` in the `place` taken for it, or with null in the one a parent holds, and gives it back the moment the run ends: `done`, `failed`, or `stopped` when `signal` ended it. */
export async function runWithin(place, run, signal) {
  let outcome = 'failed';
  try {
    const ran = await run();
    if (!ran.failed) outcome = 'done';
    else if (signal?.aborted) outcome = 'stopped';
    return ran;
  } finally {
    await place?.end(outcome);
  }
}
