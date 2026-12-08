// Runs one command in its turn on a shared resource: joins the queue, starts the command when let in, keeps its expected end moving and releases the place whatever the end.

import { endTree as endProcessTree } from '../process-tree/end.mjs';
import { lowerPriority } from '../process-tree/priority.mjs';
import { launch as launchCommand } from './launch.mjs';

export const HEARTBEAT_MS = 60 * 1000;
export const STOPPED_CODE = 130;

export class OneAttemptError extends Error {}

export const oneAttemptMessage = (resource, reason) => `a place on ${resource} gives one attempt: ${reason}; take a new place with join or run, which goes to the end of the queue`;

function exitOf(child) {
  return new Promise((resolve) => {
    child.on('error', (error) => resolve({ code: null, error }));
    child.on('exit', (code) => resolve({ code }));
  });
}

async function keepAlive(queue, place, heartbeatMs, signal) {
  while (!signal.aborted) {
    try {
      await queue.sleep(heartbeatMs, signal);
    } catch {
      return;
    }
    if (signal.aborted) return;
    try {
      queue.heartbeat(place.key, { minutes: place.minutes });
    } catch {}
  }
}

/**
 * The exit code of `command` run in its turn: STOPPED_CODE when `signal` stopped it, its tree then ended; the options are data, so a caller can add to them.
 * Throws when the command could not be started, after the place is released as failed.
 */
export async function runQueued({ place, command, args = [], then = [], belowNormal = false, cwd, env, stdio }, { queue, signal, heartbeatMs = HEARTBEAT_MS, launch = launchCommand, lower = lowerPriority, endTree = endProcessTree } = {}) {
  if (then.length > 0) throw new OneAttemptError(queue.oneAttempt(place) ? oneAttemptMessage(place.resource, 'run takes one command') : 'run takes one command');
  const named = { ...place, what: place.what ?? [command, ...args].join(' ') };
  let held;
  try {
    held = await queue.join({ ...named, pid: place.pid ?? process.pid }, { signal });
  } catch (error) {
    if (signal?.aborted) return STOPPED_CODE;
    throw error;
  }
  if (belowNormal) lower('belowNormal');
  let child;
  try {
    child = launch(command, args, { cwd, env, stdio });
  } catch (error) {
    queue.release(held.key, 'failed');
    throw error;
  }
  const beating = new AbortController();
  const stop = () => endTree(child.pid);
  if (signal?.aborted) stop();
  else signal?.addEventListener('abort', stop, { once: true });
  const beat = keepAlive(queue, held, heartbeatMs, beating.signal);
  const { code, error } = await exitOf(child);
  beating.abort();
  signal?.removeEventListener('abort', stop);
  await beat;
  const stopped = Boolean(signal?.aborted);
  queue.release(held.key, stopped ? 'stopped' : code === 0 && !error ? 'done' : 'failed');
  if (error && !stopped) throw error;
  return stopped ? STOPPED_CODE : code ?? 1;
}
