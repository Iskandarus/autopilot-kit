import { TEMP } from '../../support/temp.mjs';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { openHistory } from '../../../heavy/history/store.mjs';
import { openLessons } from '../../../heavy/lessons/store.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';

export const MINUTE = 60 * 1000;
export const turn = () => new Promise((resolve) => setImmediate(resolve));

export async function until(condition, what, limit = 20000) {
  for (let index = 0; index < limit; index += 1) {
    if (condition()) return;
    await turn();
  }
  throw new Error(`${what} did not happen within ${limit} turns of the event loop`);
}

export const tempFolder = () => mkdtempSync(join(TEMP, 'queued-run-'));

/** A queue, a history beside it with the older file `history.json`, and lessons on temp files, all on one fake clock. */
export function stores() {
  const folder = tempFolder();
  const clock = fakeClock();
  const queue = openQueue({ dir: join(folder, 'queue'), now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });
  return { folder, clock, queue, history: openHistory({ dir: join(folder, 'queue'), older: join(folder, 'history.json'), now: clock.now }), lessons: openLessons(join(folder, 'lessons.json')) };
}

/** A child that never exits by itself; `ended` lists the pids `endTree` was called with, and the child then exits with `killedCode`. */
export function fakeChild({ pid = 4242, killedCode = 1 } = {}) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  const ended = [];
  const endTree = (target) => {
    ended.push(target);
    setImmediate(() => child.emit('exit', killedCode));
  };
  return { child, ended, endTree, launch: () => child };
}

