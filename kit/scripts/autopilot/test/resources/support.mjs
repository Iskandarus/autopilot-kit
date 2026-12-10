import { TEMP } from '../support/temp.mjs';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openQueue } from '../../resources/queue.mjs';
import { openStore } from '../../resources/store.mjs';
import { fakeClock } from '../support/clock/fake-clock.mjs';

process.env.AUTOPILOT_RESOURCES_DIR = join(TEMP, 'resources-default');

export const MINUTE = 60 * 1000;

export const queueFolder = () => mkdtempSync(join(TEMP, 'resources-'));

/** A queue on a fresh temp folder, on the fake clock, with no file watch; a pid is alive unless it is in `dead`. */
export function setup({ clock = fakeClock(), sleep = clock.sleep, oneAttempt } = {}) {
  const dir = queueFolder();
  const dead = new Set();
  const queue = openQueue({ dir, now: clock.now, sleep, alive: (pid) => !dead.has(pid), watch: null, ...(oneAttempt ? { oneAttempt } : {}) });
  return { dir, clock, dead, queue };
}

export const HALF_WRITTEN = '[{"resource": "cpu", "holder": "half';

/** A queue on the fake clock whose reads of a broken state pause on that clock; `breakFor(ms)` overwrites the state with trailing bytes and rewrites it whole once the reads have paused that long. */
export function breakable({ wrapStore = (store) => store } = {}) {
  const clock = fakeClock();
  const dir = queueFolder();
  const file = join(dir, 'resources-in-use.json');
  const pauses = [];
  let whole = null;
  let repairAfter = Infinity;
  const wait = (ms) => {
    clock.wait(ms);
    pauses.push(ms);
    if (pauses.reduce((sum, pause) => sum + pause, 0) >= repairAfter) {
      writeFileSync(file, whole);
      repairAfter = Infinity;
    }
  };
  const store = wrapStore(openStore(dir, { now: clock.now, wait }));
  const queue = openQueue({ dir, store, now: clock.now, sleep: clock.sleep, wait, alive: () => true, watch: null });
  const breakFor = (ms = Infinity) => {
    whole = existsSync(file) ? readFileSync(file, 'utf8') : '[]';
    writeFileSync(file, HALF_WRITTEN);
    repairAfter = pauses.reduce((sum, pause) => sum + pause, 0) + ms;
  };
  return { clock, dir, file, pauses, queue, breakFor };
}

export const request = (holder, extra = {}) => ({ resource: 'cpu', exclusive: true, holder, agent: 'core', project: 'kit', what: `run of ${holder}`, minutes: 30, ...extra });

export function readState(dir) {
  const file = join(dir, 'resources-in-use.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
}

export function readHistory(dir) {
  const file = join(dir, 'resources-history.jsonl');
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
}

export const eventsOf = (dir, key) => readHistory(dir).filter((line) => line.key === key);

/** Tracks whether a promise has settled, without letting its rejection go unhandled. */
export function settled(promise) {
  const tracked = { done: false, value: undefined, error: undefined };
  tracked.promise = promise.then(
    (value) => Object.assign(tracked, { done: true, value }).value,
    (error) => {
      Object.assign(tracked, { done: true, error });
      throw error;
    },
  );
  tracked.promise.catch(() => {});
  return tracked;
}

export const turn = () => new Promise((resolve) => setImmediate(resolve));

export async function turns(count) {
  for (let index = 0; index < count; index += 1) await turn();
}

/** Turns the event loop until `condition` holds, failing after `limit` turns. */
export async function untilTrue(condition, what, limit = 20000) {
  for (let index = 0; index < limit; index += 1) {
    if (condition()) return;
    await turn();
  }
  throw new Error(`${what} did not happen within ${limit} turns of the event loop`);
}
