// The fixture of the remote-checks cases: the world of the remote-gates cases with the readers of `checks` (its places, its record and its log), and a count of the signal listeners a step adds.

import { config, useConfig } from '../../../config/active.mjs';
import { HOLDER, ISSUE, PR, historyLines, readJson } from '../ready/support.mjs';
import { readLog, readyWorld } from '../remote-gates/support.mjs';

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'];

/** The world of `readyWorld(options)` whose worktree is the one the task began in, with what `checks` left: `lines()` of the queue's history, the places of `checks` and of `ready`, the record and its log. */
export async function checksWorld(options) {
  const world = await readyWorld(options);
  const { worktrees } = config();
  useConfig({ ...config(), worktrees: { ...worktrees, folder: '../example-wt' } });
  const lines = () => historyLines(world.queued.dir);
  const record = () => readJson(world.recordFile());
  return {
    ...world,
    lines,
    record,
    recordLog: () => readLog(record().log),
    joined: () => lines().filter(({ event }) => event === 'joined').map(({ what }) => what),
    outcomes: () => lines().filter(({ event }) => event === 'ended').map(({ outcome }) => outcome),
    holdAsParent: () => world.queued.queue.enqueue({ resource: 'cpu', exclusive: true, holder: HOLDER, agent: 'core', project: 'kit', what: `checks ${ISSUE}`, minutes: 20, pid: process.ppid }),
  };
}

export const placeOfChecks = (name) => `checks ${ISSUE}: ${name}`;
export const placeOfReady = (name) => `ready ${ISSUE} ${PR}: ${name}`;

/** The signals listened for on any of `emitters` while `run` runs. */
export async function listenedDuring(emitters, run) {
  const seen = [];
  const note = (name) => {
    if (SIGNALS.includes(name)) seen.push(name);
  };
  emitters.forEach((emitter) => emitter.on('newListener', note));
  try {
    await run();
  } finally {
    emitters.forEach((emitter) => emitter.off('newListener', note));
  }
  return seen;
}

export const listenersLeft = (emitter) => SIGNALS.reduce((sum, name) => sum + emitter.listenerCount(name), 0);
