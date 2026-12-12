// A place in the machine's cpu queue for a gate's local run: whether a parent process holds one already, and one taken, kept alive by a heartbeat and given back.

import { HEARTBEAT_MS, keepAlive } from '../../resources/run.mjs';

const MINUTE_MS = 60 * 1000;

/** True when a process that started this one holds a cpu place, so a place of its own would wait behind it forever. */
export const heldByParent = (queue) => queue.list().some((row) => row.resource === 'cpu' && row.state === 'holding' && row.pid === process.ppid);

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
