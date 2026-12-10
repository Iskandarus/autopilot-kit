// The heavy part of ready: each check that needs the processor runs in an exclusive cpu place of its own in the machine's queue, in configuration order, taken only after every cheap gate passed and given back the moment the check ends.

import { runOneAsync } from '../checks/run.mjs';
import { projectName } from '../config/active.mjs';
import { claimMinutes } from '../gates.mjs';
import { openQueue } from '../resources/queue.mjs';
import { HEARTBEAT_MS, keepAlive } from '../resources/run.mjs';

export const WRAPPED_REFUSAL = 'ready queues its heavy checks itself and must be called without resources run: its parent process holds a cpu place, so its own place would wait behind it forever. Call ready again on its own, in the background.';

const MINUTE_MS = 60 * 1000;

const heldByParent = (queue) => queue.list().some((row) => row.resource === 'cpu' && row.state === 'holding' && row.pid === process.ppid);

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

/** Runs `check` in a place of its own claimed for what its history says it takes, kept by a heartbeat however long it runs, and released as soon as it ends. */
async function runInPlace(queue, task, check, plan) {
  const minutes = claimMinutes(check, plan);
  let held;
  try {
    held = await queue.join(placeOf(task, check, minutes));
  } catch (error) {
    return { refusal: `The processor queue gave ready no place for ${check.name}: ${error.message}. Call ready again.` };
  }
  const beating = new AbortController();
  const beat = keepAlive(queue, held, { heartbeatMs: Math.min(HEARTBEAT_MS, (minutes * MINUTE_MS) / 2), signal: beating.signal });
  let ran = null;
  try {
    ran = await runOneAsync(check, plan.log, { history: plan.history, lessons: plan.lessons });
    return ran;
  } finally {
    beating.abort();
    await beat;
    try {
      queue.release(held.key, ran && !ran.failed ? 'done' : 'failed');
    } catch {}
  }
}

/** Runs `plan.heavy` after the cheap checks in `plan.log`, one place each, stopping at the first that fails; answers the failures, or a refusal when a place was not given. */
export async function runHeavy(context, task, plan) {
  if (plan.heavy.length === 0) return { failures: [], timedOut: [] };
  const opened = openPlaces(context);
  if (opened.refusal) return opened;
  for (const check of plan.heavy) {
    const ran = await runInPlace(opened.queue, task, check, plan);
    if (ran.refusal) return ran;
    if (ran.failed) return { failures: [check.name], timedOut: ran.timedOut ? [check.name] : [] };
  }
  return { failures: [], timedOut: [] };
}
