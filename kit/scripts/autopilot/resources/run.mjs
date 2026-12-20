// Runs one command in its turn on a shared resource: joins the queue, starts the command when let in, keeps its expected end moving and releases the place whatever the end.

import { StringDecoder } from 'node:string_decoder';
import { ownTempFolder } from '../own-temp/folder.mjs';
import { endTree as endProcessTree } from '../process-tree/end.mjs';
import { lowerPriority } from '../process-tree/priority.mjs';
import { SHORT_MS, isShort } from './kinds.mjs';
import { launch as launchCommand } from './launch.mjs';

export const HEARTBEAT_MS = 60 * 1000;
export const STOPPED_CODE = 130;
export const TIMEOUT_CODE = 124;
/** The environment variable that gives a command run in a place the key of that place, through every shell between; a place on another resource than cpu leaves the key its caller had. */
export const PLACE_VARIABLE = 'AUTOPILOT_RESOURCES_PLACE';
const TEMP_PREFIX = 'autopilot-run-';
const OUTPUT_KEPT = 64 * 1024;
const MINUTE_MS = 60 * 1000;

/** The environment of a command run in a place, `env` or that of this process when none is given, with the key of the place. */
export const withPlace = (env, { resource, key }) => (resource === 'cpu' || !(env ?? process.env)[PLACE_VARIABLE] ? { ...(env ?? process.env), [PLACE_VARIABLE]: key } : env);

const writeError = (text) => process.stderr.write(`${text}\n`);

/** Removes the folder of a run once its tree is gone, and names on `err` what it left there when the command ended by itself, or the folder when it could not be removed. */
function tellLeft(temp, byItself, err) {
  let leftovers;
  try {
    leftovers = temp.close();
  } catch (error) {
    leftovers = [`${temp.path} itself, still held (${error.code})`];
    temp.held = true;
  }
  if (leftovers.length > 0 && (byItself || temp.held)) err(`resources run: the command left in its temp folder: ${leftovers.join(', ')}`);
}

export class OneAttemptError extends Error {}

function quietly(action) {
  try {
    action();
  } catch {}
}

/** Whole minutes, or tenths of one below a whole. */
const minutesOf = (ms) => Math.round((ms / MINUTE_MS) * 10) / 10;

/** The limit `localLimit` names for the run in `held`, 0 for none or when naming it threw. */
function hereLimitOf(localLimit, held) {
  try {
    const ms = localLimit?.ms(held);
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  } catch {
    return 0;
  }
}

export const oneAttemptMessage = (resource, reason) => `a place on ${resource} gives one attempt: ${reason}; take a new place with join or run, which goes to the end of the queue`;

function exitOf(child) {
  return new Promise((resolve) => {
    child.on('error', (error) => resolve({ code: null, error }));
    child.on('exit', (code) => resolve({ code }));
  });
}

function teeOutput(child, output) {
  for (const name of ['stdout', 'stderr']) {
    const decoder = new StringDecoder('utf8');
    child[name]?.on('data', (chunk) => {
      output[name] = (output[name] + decoder.write(chunk)).slice(-OUTPUT_KEPT);
      process[name].write(chunk);
    });
  }
}

/** Moves the expected end of `place` to `place.minutes` from now every `heartbeatMs` until `signal` aborts, or calls `limit.exceeded` once the run outlived `limit.ms`. */
export async function keepAlive(queue, place, { heartbeatMs = HEARTBEAT_MS, signal, limit = null }) {
  while (!signal.aborted) {
    try {
      await queue.sleep(limit ? Math.min(heartbeatMs, limit.startedAt + limit.ms - queue.now()) : heartbeatMs, signal);
    } catch {
      return;
    }
    if (signal.aborted) return;
    if (limit && queue.now() - limit.startedAt >= limit.ms) {
      limit.exceeded();
      return;
    }
    try {
      queue.heartbeat(place.key, { minutes: place.minutes });
    } catch {}
  }
}

/**
 * The exit code of `command` run in its turn: STOPPED_CODE when `signal` stopped it, TIMEOUT_CODE when it outlived `limitMs`, which is 3 min for a short place, its tree then ended in both cases.
 * `localLimit` is `{ ms(held), moved() }`: `ms` names the limit of the run here just before it starts, 0 for none; a run that outlives it before `limitMs` has its tree ended and its place released as stopped, and answers what `moved()` answers.
 * `lines.started(held)` is called with the place let in just before the start, and `lines.finished({ code, error, timedOut, overLimit, stopped, ms, limitMs, short })` once the command ended, before its place is released; what they throw is ignored.
 * `onEnd` takes `{ code, error, timedOut, overLimit, stopped, ms, output }` after the place is released; what it throws is ignored. The options are data, so a caller can add to them.
 * Throws when the command could not be started, after the place is released as failed.
 */
export async function runQueued({ place, command, args = [], then = [], belowNormal = false, cwd, env, stdio, limitMs: givenLimitMs, localLimit = null, lines = null, ownTemp = false, onEnd }, { queue, signal, heartbeatMs = HEARTBEAT_MS, launch = launchCommand, lower = lowerPriority, endTree = endProcessTree, err = writeError, tempFolder = ownTempFolder } = {}) {
  if (then.length > 0) throw new OneAttemptError(queue.oneAttempt(place) ? oneAttemptMessage(place.resource, 'run takes one command') : 'run takes one command');
  const limitMs = isShort(place) ? SHORT_MS : givenLimitMs;
  const advice = isShort(place) ? '; it is no short run: run it again without --short' : '';
  const named = { ...place, what: place.what ?? [command, ...args].join(' ') };
  let held;
  try {
    held = await queue.join({ ...named, pid: place.pid ?? process.pid }, { signal });
  } catch (error) {
    if (signal?.aborted) return STOPPED_CODE;
    throw error;
  }
  if (belowNormal) lower('belowNormal');
  const output = { stdout: '', stderr: '' };
  const capture = Boolean(onEnd) && stdio === undefined;
  const short = isShort(place);
  quietly(() => lines?.started(held));
  const hereMs = hereLimitOf(localLimit, held);
  const moves = hereMs > 0 && !(limitMs > 0 && limitMs <= hereMs);
  const ranUnderMs = moves ? hereMs : limitMs;
  let child;
  let temp = null;
  try {
    temp = ownTemp ? tempFolder(TEMP_PREFIX, { base: env ?? process.env }) : null;
    child = launch(command, args, { cwd, env: withPlace(temp ? temp.env : env, held), stdio: capture ? ['inherit', 'pipe', 'pipe'] : stdio });
  } catch (error) {
    quietly(() => temp?.close());
    quietly(() => lines?.finished({ code: null, error, timedOut: false, stopped: false, ms: 0, limitMs, short }));
    queue.release(held.key, 'failed');
    throw error;
  }
  if (capture) teeOutput(child, output);
  const beating = new AbortController();
  let abandon;
  const abandoned = new Promise((resolve) => { abandon = resolve; });
  const stop = () => {
    try {
      endTree(child.pid);
      return true;
    } catch {
      return false;
    }
  };
  let timedOut = false;
  let overLimit = false;
  const startedAt = queue.now();
  const exceeded = () => {
    if (moves) {
      overLimit = true;
      err(`resources run: ended here after ${minutesOf(queue.now() - startedAt)} min (limit ${minutesOf(hereMs)} min); the same run goes to the cloud`);
    } else {
      timedOut = true;
      err(`resources run: ended after ${Math.round((queue.now() - startedAt) / MINUTE_MS)} min (limit ${Math.round(limitMs / MINUTE_MS)} min)${advice}`);
    }
    if (stop()) return;
    queue.sleep(heartbeatMs, beating.signal).then(() => {
      err(`resources run: the tree of ${child.pid} could not be ended`);
      abandon({ code: null });
    }, () => {});
  };
  const limit = ranUnderMs > 0 ? { startedAt, ms: ranUnderMs, exceeded } : null;
  if (signal?.aborted) stop();
  else signal?.addEventListener('abort', stop, { once: true });
  const beat = keepAlive(queue, held, { heartbeatMs, signal: beating.signal, limit });
  const { code, error } = await Promise.race([exitOf(child), abandoned]);
  beating.abort();
  signal?.removeEventListener('abort', stop);
  await beat;
  const stopped = Boolean(signal?.aborted);
  const ms = queue.now() - startedAt;
  if (temp) tellLeft(temp, !timedOut && !overLimit && !stopped && !error, err);
  const cut = { timedOut: timedOut && !stopped, overLimit: overLimit && !stopped };
  quietly(() => lines?.finished({ code, error, ...cut, stopped, ms, limitMs: ranUnderMs, short }));
  queue.release(held.key, stopped || overLimit ? 'stopped' : !timedOut && code === 0 && !error ? 'done' : 'failed');
  try {
    onEnd?.({ code, error, ...cut, stopped, ms, output });
  } catch {}
  if (stopped) return STOPPED_CODE;
  if (overLimit) return localLimit.moved();
  if (timedOut) return TIMEOUT_CODE;
  if (error) throw error;
  return code ?? 1;
}
