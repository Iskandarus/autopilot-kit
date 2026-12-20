// The world of the cases of the limit here: the repository of the run cloud cases with the kit's module of the limit in its main folder, children whose ends follow the fake clock, and `run cpu` called with its output caught.

import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE } from '../../../config/load.mjs';
import { LIMIT_MODULE } from '../../../resources/cloud/move.mjs';
import { main } from '../../../resources/resources.mjs';
import { writeConfig, writeFiles } from '../../config/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { historyLines, runLines } from '../history/lines.mjs';
import { queueFolder } from '../support.mjs';
import { PLACE, world } from '../in-cloud/support.mjs';

export const MINUTE = 60 * 1000;

/** The repository of `world(options)` whose main folder holds the kit's module of the limit unless `module` is false, its configuration then changed by `change`. */
export function limitWorld({ module = true, change = () => {}, ...options } = {}) {
  const made = world(options);
  if (module) writeFiles(made.root, { [LIMIT_MODULE]: '// the module of the limit\n' });
  changeConfig(made.root, change);
  return made;
}

/** Rewrites the configuration at `root` as `change` leaves it. */
export function changeConfig(root, change) {
  const raw = JSON.parse(readFileSync(join(root, CONFIG_FILE), 'utf8'));
  change(raw);
  writeConfig(root, raw);
}

/** Children started in turn as `plan` says, each `{ pid, exitAt, code, onStart }`, the last repeating: one exits with `code` once `exitAt` ms of `clock` passed since its start, or never; `endTree` ends one at once with 1. */
export function children(clock, plan) {
  const started = [];
  const ended = [];
  const byPid = new Map();
  const launch = (command, args, options = {}) => {
    const step = plan[Math.min(started.length, plan.length - 1)];
    const child = Object.assign(new EventEmitter(), { pid: step.pid, stdout: new EventEmitter(), stderr: new EventEmitter(), done: false });
    const at = clock.now();
    const exit = (code) => {
      if (child.done) return;
      child.done = true;
      child.emit('exit', code);
    };
    byPid.set(step.pid, exit);
    started.push({ pid: step.pid, at, words: [command, ...args], cwd: options.cwd });
    if (step.exitAt !== undefined) {
      const poll = () => (child.done ? null : clock.now() - at >= step.exitAt ? exit(step.code) : setImmediate(poll));
      setImmediate(poll);
    }
    step.onStart?.();
    return child;
  };
  const endTree = (pid) => {
    ended.push({ pid, at: clock.now() });
    setImmediate(() => byPid.get(pid)?.(1));
  };
  return { launch, endTree, started, ended };
}

/** One call of `run` on `resource`, the processor unless told, with the place options of the cases and `argv`, on `clock` and the queue folder `dir`, its children from `kids`; answers the exit code, the lines of stderr and stdout. */
export async function runHere(argv, { cwd, clock, dir, kids, signal, resource = 'cpu', deps = {} }) {
  const err = [];
  let stdout = '';
  const code = await main(['run', resource, ...PLACE, ...argv], {
    dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null,
    launch: kids.launch, endTree: kids.endTree, lower: () => {},
    cwd, cloudClock: clock, signal,
    write: (text) => { stdout += text; },
    out: (text) => { stdout += `${text}\n`; },
    err: (text) => err.push(text),
    ...deps,
  });
  return { code, err, stdout };
}

/** A fresh fake clock and queue folder. */
export const fresh = () => ({ clock: fakeClock(), dir: queueFolder() });

/** The finished run lines in `dir`. */
export const finishedIn = (dir) => runLines(dir).filter(({ event }) => event === 'finished');

/** The lines of the places in `dir` on `resource`, or on a cloud for `cloud:`. */
export const placeLines = (dir, resource) => historyLines(dir).filter((line) => String(line.resource).startsWith(resource));
