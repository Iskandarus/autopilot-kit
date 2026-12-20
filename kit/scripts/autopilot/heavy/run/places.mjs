// The places of a gate in the machine's queue: the fields that name one, and for a local run in the cpu queue whether a parent process holds one already, and one taken, kept alive by a heartbeat and given back, at once after a run made in it.

import { projectName } from '../../config/active.mjs';
import { SHORT_MINUTES } from '../../resources/kinds.mjs';
import { holding } from '../../resources/rules.mjs';
import { HEARTBEAT_MS, PLACE_VARIABLE, keepAlive } from '../../resources/run.mjs';

const MINUTE_MS = 60 * 1000;

/** The fields that say whose place it is, of which `step`, for `what` and for how many `minutes`. */
export const placeFields = ({ step, what, minutes }) => ({ holder: process.env.AUTOPILOT_RESOURCES_HOLDER || projectName(), agent: step, project: projectName(), what, minutes });

/** The exclusive place on the processor this process asks for a local run named by the `fields` of a place. */
export const cpuRequest = (fields) => ({ resource: 'cpu', exclusive: true, ...fields, pid: process.pid });

export const cpuPlace = (named) => cpuRequest(placeFields(named));

/** The short place on the processor for a local run of at most `SHORT_MINUTES`: it starts beside any place but an alone one, one short place at a time. */
export const shortPlace = (named) => ({ resource: 'cpu', exclusive: false, short: true, ...placeFields({ ...named, minutes: Math.min(named.minutes, SHORT_MINUTES) }), pid: process.pid });

/** The shared place on the processor for a local run of a few files: it starts beside other shared and short places and waits for an exclusive one, with no cap of its minutes. */
export const sharedPlace = (named) => ({ resource: 'cpu', exclusive: false, ...placeFields(named), pid: process.pid });

/** The cpu place among `entries` a process above this one holds, as its parent or as the `resources run` whose key `env` carries, so a place of its own would wait behind it forever; null when there is none. */
export function parentAmong(entries, env = process.env) {
  const key = env[PLACE_VARIABLE];
  return entries.find((entry) => entry.resource === 'cpu' && holding(entry) && (entry.pid === process.ppid || (Boolean(key) && entry.key === key))) ?? null;
}

export const parentPlace = (queue, env = process.env) => parentAmong(queue.list(), env);

/** The fields of the run lines of `step` that say whose run it is, as its places say it. */
export const runFields = (step) => {
  const { holder, agent, project } = placeFields({ step });
  return { holder, agent, project };
};

/** What `step` answers when the queue gave it no place for `check`, `why` being the reason. */
export const noPlaceFor = (step, check, why) => `The queue gave ${step} no place for ${check}: ${why}. Call ${step} again.`;

/** Joins the queue with `place`, or with `joined` as that call waits for a place joined before, and keeps it alive; answers `{ resource, key, short, lengthen(minutes), end(outcome) }`, `lengthen` claiming it for `minutes` from now on and `end` giving it back as `done`, `failed` or `stopped`. Throws when the queue gives no place or `signal` aborts the wait for it. */
export async function takePlace(queue, place, { signal, joined = null } = {}) {
  const held = await (joined ? joined({ signal }) : queue.join(place, { signal }));
  const beating = new AbortController();
  const claim = { key: held.key, minutes: held.minutes };
  const beat = keepAlive(queue, claim, { heartbeatMs: Math.min(HEARTBEAT_MS, (held.minutes * MINUTE_MS) / 2), signal: beating.signal });
  return {
    resource: held.resource,
    key: held.key,
    short: held.short === true,
    lengthen(minutes) {
      claim.minutes = minutes;
      try {
        queue.heartbeat(held.key, { minutes });
      } catch {}
    },
    async end(outcome) {
      beating.abort();
      await beat;
      try {
        queue.release(held.key, outcome);
      } catch {}
    },
  };
}

/** Runs `run` in the `place` taken for it, or with null in the one a parent holds, and gives it back the moment the run ends: `done`, `failed`, or `stopped` when `signal` ended it or it outlived the limit of a run here. */
export async function runWithin(place, run, signal) {
  let outcome = 'failed';
  try {
    const ran = await run();
    if (!ran.failed) outcome = 'done';
    else if (signal?.aborted || (ran.overrun && !place?.short)) outcome = 'stopped';
    return ran;
  } finally {
    await place?.end(outcome);
  }
}
