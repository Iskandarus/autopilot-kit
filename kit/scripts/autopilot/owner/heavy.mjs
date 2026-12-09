// The heavy part of ready: the checks that need the processor run in one exclusive cpu place of the machine's queue, taken only after every cheap gate passed.

import { projectName } from '../config/active.mjs';
import { claimMinutes, runChecks } from '../gates.mjs';
import { openQueue } from '../resources/queue.mjs';

export const WRAPPED_REFUSAL = 'ready queues its heavy checks itself and must be called without resources run: its parent process holds a cpu place, so its own place would wait behind it forever. Call ready again on its own, in the background.';

const heldByParent = (queue) => queue.list().some((row) => row.resource === 'cpu' && row.state === 'holding' && row.pid === process.ppid);

function placeOf({ number, pr }, plan) {
  return {
    resource: 'cpu',
    exclusive: true,
    holder: process.env.AUTOPILOT_RESOURCES_HOLDER || projectName(),
    agent: 'ready',
    project: projectName(),
    what: `ready ${number} ${pr}: ${plan.heavy.map(({ name }) => name).join(', ')}`,
    minutes: claimMinutes(plan.heavy, plan),
    pid: process.pid,
  };
}

async function takePlace(context, task, plan) {
  try {
    const queue = context.queue ?? openQueue();
    if (heldByParent(queue)) return { refusal: WRAPPED_REFUSAL };
    const place = await queue.join(placeOf(task, plan));
    queue.heartbeat(place.key, { minutes: claimMinutes(plan.heavy, plan) + plan.heavy.length });
    return { queue, place };
  } catch (error) {
    return { refusal: `The processor queue gave ready no place: ${error.message}. No heavy check ran; call ready again.` };
  }
}

/** Runs `plan.heavy` after the cheap checks in `plan.log`, inside one exclusive cpu place claimed for the sum of their limits; answers their failures, or a refusal when no place was taken. */
export async function runHeavy(context, task, plan) {
  if (plan.heavy.length === 0) return { failures: [], timedOut: [] };
  const taken = await takePlace(context, task, plan);
  if (taken.refusal) return taken;
  let outcome = 'failed';
  try {
    const result = runChecks(plan.heavy, plan.log, { append: true, history: plan.history, lessons: plan.lessons });
    if (result.failures.length === 0) outcome = 'done';
    return result;
  } finally {
    try {
      taken.queue.release(taken.place.key, outcome);
    } catch {}
  }
}
