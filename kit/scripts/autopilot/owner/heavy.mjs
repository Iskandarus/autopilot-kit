// The heavy part of ready and of checks: each check that needs the processor runs, in configuration order and only after every cheap gate passed, remotely when the project names a runner and it gives a verdict, else in an exclusive cpu place of its own in the machine's queue, given back the moment the check ends.

import { runOneAsync } from '../checks/run.mjs';
import { projectName } from '../config/active.mjs';
import { claimMinutes } from '../gates.mjs';
import { heldByParent, takePlace } from '../heavy/run/places.mjs';
import { runHeavyChecks } from '../heavy/run/remote.mjs';
import { openQueue } from '../resources/queue.mjs';

export const WRAPPED_REFUSAL = 'ready queues its heavy checks itself and must be called without resources run: its parent process holds a cpu place, so its own place would wait behind it forever. Call ready again on its own, in the background.';

function placeOf({ step, what }, check, minutes) {
  return {
    resource: 'cpu',
    exclusive: true,
    holder: process.env.AUTOPILOT_RESOURCES_HOLDER || projectName(),
    agent: step,
    project: projectName(),
    what: `${what}: ${check.name}`,
    minutes,
    pid: process.pid,
  };
}

/** The queue `step` takes its places in, or a refusal when it cannot be read; when the parent process holds a cpu place, `{ queue: null }` for a step that `joinsParent`, else a refusal. */
function openPlaces(context, { step, joinsParent = false }) {
  try {
    const queue = context.queue ?? openQueue();
    if (!heldByParent(queue)) return { queue };
    return joinsParent ? { queue: null } : { refusal: WRAPPED_REFUSAL };
  } catch (error) {
    return { refusal: `The processor queue gave ${step} no place: ${error.message}. No heavy check ran; call ${step} again.`, why: error.message };
  }
}

/** Runs `check` in a place of its own claimed for what its history says it takes, kept by a heartbeat however long it runs, and released as soon as it ends, or with no queue in the place its parent holds; an abort of `signal` ends the wait and the run. */
async function runInPlace(queue, task, check, plan, signal) {
  const run = () => runOneAsync(check, plan.log, { history: plan.history, lessons: plan.lessons, signal });
  if (!queue) return run();
  const minutes = claimMinutes(check, plan);
  let place;
  try {
    place = await takePlace(queue, placeOf(task, check, minutes), { signal });
  } catch (error) {
    return { refusal: `The processor queue gave ${task.step} no place for ${check.name}: ${error.message}. Call ${task.step} again.`, why: error.message };
  }
  let outcome = 'failed';
  try {
    const ran = await run();
    if (!ran.failed) outcome = 'done';
    else if (signal?.aborted) outcome = 'stopped';
    return ran;
  } finally {
    await place.end(outcome);
  }
}

/** Runs `plan.heavy` after the cheap checks in `plan.log`, remotely as `plan.remote` chooses, else one place each, stopping at the first that fails unless `plan.toEnd`; `task` is `{ step, what, joinsParent? }`, the step and how its places name it. Answers the failures and the runs, or `{ refusal, why, runs }` when a place was not given, `runs` holding those before it, with `remote` and `stopped` as the choice gives them. */
export async function runHeavy(context, task, plan) {
  if (plan.heavy.length === 0) return { failures: [], timedOut: [], runs: [] };
  let opened = null;
  const local = async (check, signal) => {
    opened ??= openPlaces(context, task);
    return opened.refusal ? opened : runInPlace(opened.queue, task, check, plan, signal);
  };
  return runHeavyChecks(plan.heavy, { choice: plan.remote ?? null, root: plan.root, log: plan.log, local, clock: context.remoteClock, toEnd: plan.toEnd });
}
