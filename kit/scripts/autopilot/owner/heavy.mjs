// The heavy part of ready and of checks: each check that needs the processor runs, in configuration order and only after every cheap gate passed, where `checks.runOn` and the mark of the check send it: remotely, or in a cpu place of its own in the machine's queue, exclusive, shared or first a short one, given back the moment the check ends.

import { runOneAsync } from '../checks/run.mjs';
import { claimMinutes } from '../gates.mjs';
import { cpuPlace, noPlaceFor, parentPlace, placeFields, runWithin, sharedPlace, takePlace } from '../heavy/run/places.mjs';
import { runHeavyChecks } from '../heavy/run/remote.mjs';
import { runShort } from '../heavy/run/short.mjs';
import { openQueue } from '../resources/queue.mjs';

export const WRAPPED_REFUSAL = 'ready queues its heavy checks itself and must be called without resources run: its parent process holds a cpu place, so its own place would wait behind it forever. Call ready again on its own, in the background.';

/** How the place of `check` in `task` is named, for what its history says it takes. */
const named = ({ step, what }, check, plan) => ({ step, what: `${what}: ${check.name}`, minutes: claimMinutes(check, plan) });

/** The queue `step` takes its places in, or a refusal when it cannot be read; when the parent process holds a cpu place, `{ queue: null, parent }` for a step that `joinsParent`, else a refusal. */
function openPlaces(context, { step, joinsParent = false }) {
  try {
    const queue = context.queue ?? openQueue();
    const parent = parentPlace(queue);
    if (!parent) return { queue };
    return joinsParent ? { queue: null, parent } : { refusal: WRAPPED_REFUSAL };
  } catch (error) {
    return { refusal: `The processor queue gave ${step} no place: ${error.message}. No heavy check ran; call ${step} again.`, why: error.message };
  }
}

/** Runs `check` in a place of its own claimed for what its history says it takes, kept by a heartbeat however long it runs, and released as soon as it ends, or with no queue in the place its parent holds; a check marked `short` goes first in a short place and one marked `shared` in a shared place, unless the cloud fell back; `goes` holds the place already joined for a check the gate chose to run here, its limit and its reason; an abort of `signal` ends the wait and the run. */
async function runInPlace({ queue, parent }, task, check, plan, signal, { fellBack = false, goes = null } = {}) {
  const run = (place) => runOneAsync(check, plan.log, { history: plan.history, lessons: plan.lessons, signal, place, capMs: goes?.capMs, why: goes?.why });
  if (!queue) return run(parent);
  const inPlace = async (kind) => {
    let place;
    try {
      place = await takePlace(queue, kind(named(task, check, plan)), { signal, joined: goes?.joined });
    } catch (error) {
      return { refusal: noPlaceFor(task.step, check.name, error.message), why: error.message };
    }
    return runWithin(place, () => run(place), signal);
  };
  const exclusive = () => inPlace(cpuPlace);
  if (check.shared && !fellBack) return inPlace(sharedPlace);
  if (!check.short || fellBack) return exclusive();
  return runShort(queue, named(task, check, plan), check, { log: plan.log, history: plan.history, lessons: plan.lessons, signal, exclusive });
}

/** Runs `plan.heavy` after the cheap checks in `plan.log`, remotely as `plan.remote` chooses, else one place each, stopping at the first that fails unless `plan.toEnd`; `task` is `{ step, what, joinsParent? }`, the step and how its places name it. Answers the failures and the runs, or `{ refusal, why, runs }` when a place was not given or the cloud alone was to run a check and gave no verdict, `runs` holding those before it, with `remote` and `stopped` as the choice gives them. */
export async function runHeavy(context, task, plan) {
  if (plan.heavy.length === 0) return { failures: [], timedOut: [], runs: [] };
  let opened = null;
  const local = async (check, signal, { fellBack, log = plan.log, goes } = {}) => {
    const places = goes?.joined ? { queue: goes.place.queue } : (opened ??= openPlaces(context, task));
    return places.refusal ? places : runInPlace(places, task, check, { ...plan, log }, signal, { fellBack, goes });
  };
  const cloud = (check) => ({ queue: context.queue, ...placeFields(named(task, check, plan)) });
  return runHeavyChecks(plan.heavy, { choice: plan.remote ?? null, root: plan.root, log: plan.log, history: plan.history, local, cloud, joinsParent: task.joinsParent, clock: context.remoteClock, toEnd: plan.toEnd });
}
