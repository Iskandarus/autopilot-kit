// The places of a gate in the machine's queue: the fields that name one, and for a local run in the cpu queue whether a parent process holds one already, and one taken, kept alive by a heartbeat and given back, at once after a run made in it.

import { projectName } from '../../config/active.mjs';
import { SHORT_MINUTES } from '../../resources/kinds.mjs';
import { HEARTBEAT_MS, PLACE_VARIABLE, keepAlive } from '../../resources/run.mjs';

const MINUTE_MS = 60 * 1000;

/** The fields that say whose place it is, of which `step`, for `what` and for how many `minutes`. */
export const placeFields = ({ step, what, minutes }) => ({ holder: process.env.AUTOPILOT_RESOURCES_HOLDER || projectName(), agent: step, project: projectName(), what, minutes });

/** The exclusive place on the processor this process asks for a local run. */
export const cpuPlace = (named) => ({ resource: 'cpu', exclusive: true, ...placeFields(named), pid: process.pid });

/** The short place on the processor for a local run of at most `SHORT_MINUTES`: it starts beside any place but an alone one, one short place at a time. */
export const shortPlace = (named) => ({ resource: 'cpu', exclusive: false, short: true, ...placeFields({ ...named, minutes: Math.min(named.minutes, SHORT_MINUTES) }), pid: process.pid });

/** True when a process above this one holds a cpu place of `queue`, as its parent or as the `resources run` whose key `env` carries, so a place of its own would wait behind it forever. */
export function heldByParent(queue, env = process.env) {
  const key = env[PLACE_VARIABLE];
  return queue.list().some((row) => row.resource === 'cpu' && row.state === 'holding' && (row.pid === process.ppid || (Boolean(key) && row.key === key)));
}

/** What `step` answers when the queue gave it no place for `check`, `why` being the reason. */
export const noPlaceFor = (step, check, why) => `The queue gave ${step} no place for ${check}: ${why}. Call ${step} again.`;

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
