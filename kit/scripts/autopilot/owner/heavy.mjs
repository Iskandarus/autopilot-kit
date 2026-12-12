// The heavy part of ready: each check that needs the processor runs, in configuration order and only after every cheap gate passed, remotely when the project names a runner and it gives a verdict, else in an exclusive cpu place of its own in the machine's queue, given back the moment the check ends.

import { runOneAsync } from '../checks/run.mjs';
import { projectName } from '../config/active.mjs';
import { claimMinutes } from '../gates.mjs';
import { heldByParent, takePlace } from '../heavy/run/places.mjs';
import { runHeavyChecks } from '../heavy/run/remote.mjs';
import { openQueue } from '../resources/queue.mjs';

export const WRAPPED_REFUSAL = 'ready queues its heavy checks itself and must be called without resources run: its parent process holds a cpu place, so its own place would wait behind it forever. Call ready again on its own, in the background.';

function placeOf({ number, pr }, check, minutes) {
  return {
    resource: 'cpu',
    exclusive: true,
    holder: process.env.AUTOPILOT_RESOURCES_HOLDER || projectName(),
    agent: 'ready',
    project: projectName(),
    what: `ready ${number} ${pr}: ${check.name}`,
    minutes,
    pid: process.pid,
  };
}

/** The queue ready takes its places in, or a refusal when it cannot be read or ready's parent holds a cpu place. */
function openPlaces(context) {
  try {
    const queue = context.queue ?? openQueue();
    return heldByParent(queue) ? { refusal: WRAPPED_REFUSAL } : { queue };
  } catch (error) {
    return { refusal: `The processor queue gave ready no place: ${error.message}. No heavy check ran; call ready again.` };
  }
}

/** Runs `check` in a place of its own claimed for what its history says it takes, kept by a heartbeat however long it runs, and released as soon as it ends; an abort of `signal` ends the wait and the run. */
async function runInPlace(queue, task, check, plan, signal) {
  const minutes = claimMinutes(check, plan);
  let place;
  try {
    place = await takePlace(queue, placeOf(task, check, minutes), { signal });
  } catch (error) {
    return { refusal: `The processor queue gave ready no place for ${check.name}: ${error.message}. Call ready again.` };
  }
  let outcome = 'failed';
  try {
    const ran = await runOneAsync(check, plan.log, { history: plan.history, lessons: plan.lessons, signal });
    if (!ran.failed) outcome = 'done';
    else if (signal?.aborted) outcome = 'stopped';
    return ran;
  } finally {
    await place.end(outcome);
  }
}

/** Runs `plan.heavy` after the cheap checks in `plan.log`, remotely as `plan.remote` chooses, else one place each, stopping at the first that fails; answers the failures, or a refusal when a place was not given, with `remote` and `stopped` as the choice gives them. */
export async function runHeavy(context, task, plan) {
  if (plan.heavy.length === 0) return { failures: [], timedOut: [] };
  let opened = null;
  const local = async (check, signal) => {
    opened ??= openPlaces(context);
    return opened.refusal ? opened : runInPlace(opened.queue, task, check, plan, signal);
  };
  return runHeavyChecks(plan.heavy, { choice: plan.remote ?? null, root: plan.root, log: plan.log, local, clock: context.remoteClock });
}
