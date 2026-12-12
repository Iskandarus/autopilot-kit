// What the autopilot keeps between steps: the last event it read, the plan-limit windows the owner was warned of, the column a task left for the owner, the posts whose move to the owner is still to do, the cards whose checks passed before the post, the trees a gate of ready found green, and the task a chat alone holds the main folder for.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STOP_FILES = { graceful: 'STOP', now: 'STOP_NOW' };
const GATES_KEPT = 20;

export function openState(stateDir) {
  const file = join(stateDir, 'service.json');
  const data = { lastSeen: 0, limitsWarned: {}, handedOver: {}, posted: {}, checked: {} };
  if (existsSync(file)) {
    try {
      Object.assign(data, JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      rmSync(file, { force: true });
    }
  }
  const save = () => {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(file, JSON.stringify(data, null, 2));
  };
  return { data, save };
}

export function handedOverFrom(stateDir, issue) {
  return openState(stateDir).data.handedOver[issue] ?? null;
}

export function setHandedOverFrom(stateDir, issue, step) {
  const state = openState(stateDir);
  if (step) state.data.handedOver[issue] = step;
  else delete state.data.handedOver[issue];
  state.save();
}

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** What was kept with a post whose move to the owner is still to do: `{}` when nothing was, null when there is no such post. */
export function postedEntry(stateDir, key) {
  const value = openState(stateDir).data.posted[key];
  if (value === true) return {};
  return isEntry(value) ? value : null;
}

export const wasPosted = (stateDir, key) => postedEntry(stateDir, key) !== null;

export function markPosted(stateDir, key, entry = {}) {
  const state = openState(stateDir);
  state.data.posted[key] = Object.keys(entry).length > 0 ? entry : true;
  state.save();
}

const checkMarks = (data) => {
  if (!isEntry(data.checked)) data.checked = {};
  return data.checked;
};

/** What was kept with a card whose checks passed before it was posted, or null when there is no such mark. */
export function checkedEntry(stateDir, key) {
  const value = checkMarks(openState(stateDir).data)[key];
  return isEntry(value) ? value : null;
}

export function markChecked(stateDir, key, entry) {
  const state = openState(stateDir);
  checkMarks(state.data)[key] = entry;
  state.save();
}

/** Forgets the post and the checks mark of `key`. */
export function clearPosted(stateDir, key) {
  const state = openState(stateDir);
  delete state.data.posted[key];
  delete checkMarks(state.data)[key];
  state.save();
}

/** Forgets the posts and the checks marks of every card of `issue`. */
export function clearPostedOf(stateDir, issue) {
  const state = openState(stateDir);
  const marks = checkMarks(state.data);
  for (const map of [state.data.posted, marks]) {
    for (const key of Object.keys(map)) {
      if (key.split(' ')[1] === String(issue)) delete map[key];
    }
  }
  state.save();
}

/** The gate of `ready` recorded for `tree`, or null. */
export function gateEntry(stateDir, tree) {
  const { gates } = openState(stateDir).data;
  return isEntry(gates) && Object.hasOwn(gates, tree) && isEntry(gates[tree]) ? gates[tree] : null;
}

/** Records the gate that found `tree` green as the newest and forgets all but the last 20. */
export function keepGate(stateDir, tree, entry) {
  const state = openState(stateDir);
  const older = Object.entries(isEntry(state.data.gates) ? state.data.gates : {}).filter(([key]) => key !== tree);
  state.data.gates = Object.fromEntries([...older, [tree, entry]].slice(-GATES_KEPT));
  state.save();
}

export function mainFolderTask(stateDir) {
  return openState(stateDir).data.mainFolderTask ?? null;
}

export function setMainFolderTask(stateDir, task) {
  const state = openState(stateDir);
  if (task) state.data.mainFolderTask = task;
  else delete state.data.mainFolderTask;
  state.save();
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
