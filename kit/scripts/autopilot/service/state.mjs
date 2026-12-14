// What the autopilot keeps between steps: the last event it read, the plan-limit windows the owner was warned of, the column a task left for the owner, the posts whose move to the owner is still to do, the cards whose checks passed before the post, the trees a gate of ready found green, the task a chat alone holds the main folder for, and the number of tasks at once the user set; the open questions are in state/questions.mjs, the events carried out in state/carried.mjs.

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { proveWritable, readState, updateState } from './state/file.mjs';
import { keep, stateReason, tryRead } from './state/kept.mjs';

export { keep, proveWritable, stateReason, tryRead, updateState };

const STOP_FILES = { graceful: 'STOP', now: 'STOP_NOW' };
const GATES_KEPT = 20;

/** The state as it is now; `clock` (`{now, wait}`), here and below, is the one the waits for the file and its lock run on. */
export const openState = (stateDir, clock) => ({ data: readState(stateDir, clock) });

export function handedOverFrom(stateDir, issue, clock) {
  return openState(stateDir, clock).data.handedOver[issue] ?? null;
}

export function setHandedOverFrom(stateDir, issue, step, clock) {
  updateState(stateDir, (data) => {
    if (step) data.handedOver[issue] = step;
    else delete data.handedOver[issue];
  }, clock);
}

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** What was kept with a post whose move to the owner is still to do: `{}` when nothing was, null when there is no such post. */
export function postedEntry(stateDir, key, clock) {
  const value = openState(stateDir, clock).data.posted[key];
  if (value === true) return {};
  return isEntry(value) ? value : null;
}

export const wasPosted = (stateDir, key, clock) => postedEntry(stateDir, key, clock) !== null;

/** Marks the post `key` with its `entry`, and runs `alongside(data)` in the same write. */
export function markPosted(stateDir, key, entry = {}, clock = undefined, alongside = () => {}) {
  updateState(stateDir, (data) => {
    data.posted[key] = Object.keys(entry).length > 0 ? entry : true;
    alongside(data);
  }, clock);
}

const checkMarks = (data) => {
  if (!isEntry(data.checked)) data.checked = {};
  return data.checked;
};

/** What was kept with a card whose checks passed before it was posted, or null when there is no such mark. */
export function checkedEntry(stateDir, key, clock) {
  const value = checkMarks(openState(stateDir, clock).data)[key];
  return isEntry(value) ? value : null;
}

export function markChecked(stateDir, key, entry, clock) {
  updateState(stateDir, (data) => {
    checkMarks(data)[key] = entry;
  }, clock);
}

/** Forgets the post and the checks mark of `key`. */
export function clearPosted(stateDir, key, clock) {
  updateState(stateDir, (data) => {
    delete data.posted[key];
    delete checkMarks(data)[key];
  }, clock);
}

/** Forgets the posts and the checks marks of every card of `issue`, and returns what `alongside(data)` answers in the same write. */
export function clearPostedOf(stateDir, issue, clock, alongside = () => {}) {
  return updateState(stateDir, (data) => {
    for (const map of [data.posted, checkMarks(data)]) {
      for (const key of Object.keys(map)) {
        if (key.split(' ')[1] === String(issue)) delete map[key];
      }
    }
    return alongside(data);
  }, clock);
}

/** The gate of `ready` the state `data` holds for `tree`, or null. */
export function gateIn({ gates }, tree) {
  return isEntry(gates) && Object.hasOwn(gates, tree) && isEntry(gates[tree]) ? gates[tree] : null;
}

/** Records the gate that found `tree` green as the newest and forgets all but the last 20. */
export function keepGate(stateDir, tree, entry, clock) {
  updateState(stateDir, (data) => {
    const older = Object.entries(isEntry(data.gates) ? data.gates : {}).filter(([key]) => key !== tree);
    data.gates = Object.fromEntries([...older, [tree, entry]].slice(-GATES_KEPT));
  }, clock);
}

export function mainFolderTask(stateDir, clock) {
  return openState(stateDir, clock).data.mainFolderTask ?? null;
}

export function setMainFolderTask(stateDir, task, clock) {
  updateState(stateDir, (data) => {
    if (task) data.mainFolderTask = task;
    else delete data.mainFolderTask;
  }, clock);
}

export function tasksAtOnce(stateDir, clock) {
  return openState(stateDir, clock).data.tasksAtOnce ?? null;
}

export function setTasksAtOnce(stateDir, number, clock) {
  updateState(stateDir, (data) => {
    if (number) data.tasksAtOnce = number;
    else delete data.tasksAtOnce;
  }, clock);
}

export function requestStop(stateDir, mode) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, STOP_FILES[mode] ?? STOP_FILES.graceful), new Date().toISOString());
}

export function clearStops(stateDir) {
  for (const name of Object.values(STOP_FILES)) rmSync(join(stateDir, name), { force: true });
}

export function stopFile(stateDir) {
  if (existsSync(join(stateDir, STOP_FILES.now))) return 'now';
  if (existsSync(join(stateDir, STOP_FILES.graceful))) return 'graceful';
  return null;
}
