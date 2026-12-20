// The autopilot's state file service.json: read again while another process replaces it, changed only under its lock and replaced whole through a temporary file.

import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { dropLock, takeLock } from '../../resources/store.mjs';

const STATE_FILE = 'service.json';
const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
const NOT_JSON = 'NOT_JSON';
const RETRY_MS = 3000;
const PAUSE_MS = 20;

class BrokenState extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** The state file or its lock could not be used: the message names the file with its path once, and `code` is the one the system gave. */
export class StateFileError extends Error {
  constructor(file, cause) {
    super(`the state file ${file} could not be used: ${cause.message.replaceAll(file, basename(file))}`, { cause });
    this.code = cause.code;
  }
}

function using(file, action) {
  try {
    return action();
  } catch (error) {
    throw error instanceof StateFileError ? error : new StateFileError(file, error);
  }
}

const emptyState = () => ({ lastSeen: 0, limitsWarned: {}, handedOver: {}, posted: {}, checked: {} });

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function retried(action, codes, { now = Date.now, wait = pause } = {}) {
  const since = now();
  const deadline = since + RETRY_MS;
  for (;;) {
    try {
      return action();
    } catch (error) {
      if (!codes.includes(error.code) || now() > deadline) throw error;
      wait(PAUSE_MS, since);
    }
  }
}

function parsed(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new BrokenState(error.message, NOT_JSON);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new BrokenState('it holds no JSON object');
  return value;
}

/** The state in `file`, the empty one when there is no file; throws `BrokenState` when the file holds no state. */
function load(file, clock) {
  try {
    return Object.assign(emptyState(), retried(() => parsed(readFileSync(file, 'utf8')), [...BUSY, NOT_JSON], clock));
  } catch (error) {
    if (error.code === 'ENOENT') return emptyState();
    throw error;
  }
}

function loadOrSetAside(file, clock) {
  try {
    return load(file, clock);
  } catch (error) {
    if (!(error instanceof BrokenState)) throw error;
    const aside = `${file}.broken`;
    retried(() => renameSync(file, aside), BUSY, clock);
    console.warn(`The state file of the autopilot could not be used (${error.message}) and is set aside as ${aside}, in place of an older one if there was one. The autopilot goes on with an empty state: the baseline, the passed gates, the main folder's task and the list of open questions are forgotten, and a card that waits for its repeat can be posted twice. An event of the owner that is not acknowledged yet can be carried out twice.`);
    return emptyState();
  }
}

/** Writes `text` to `file` whole: into a temporary file beside it, which is then renamed over it, tried again for a few seconds while the system keeps `file` busy. */
export function replaceWhole(file, text, clock) {
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(temp, text);
    retried(() => renameSync(temp, file), BUSY, clock);
  } finally {
    try {
      unlinkSync(temp);
    } catch {}
  }
}

const tellUndropped = (error, lock, finished) => {
  console.warn(`The lock ${lock} could not be removed: ${error.message}. ${finished ? 'What was written holds, and a' : 'A'} later step takes the lock over.`);
};

/** Runs `action` under the lock of `file`; a failed drop of the lock goes to `onUndropped(error, lock, finished)`, `finished` false when `action` threw, and leaves the outcome of `action` as it is. */
function underLock(file, clock, action, onUndropped = tellUndropped) {
  const lock = `${file}.lock`;
  const nonce = using(file, () => {
    mkdirSync(dirname(file), { recursive: true });
    return takeLock(lock, clock);
  });
  let finished = false;
  try {
    const result = action();
    finished = true;
    return result;
  } finally {
    try {
      dropLock(lock, nonce);
    } catch (error) {
      onUndropped(error, lock, finished);
    }
  }
}

/** The state in `stateDir`; a file that stays broken is set aside under the lock, and one that cannot be used throws `StateFileError`. `clock` is `{now, wait}`. */
export function readState(stateDir, clock) {
  const file = join(stateDir, STATE_FILE);
  return using(file, () => {
    try {
      return load(file, clock);
    } catch (error) {
      if (!(error instanceof BrokenState)) throw error;
      return underLock(file, clock, () => loadOrSetAside(file, clock));
    }
  });
}

/** Reads the state, applies the synchronous `change(data)` and writes it as one step under the lock, and returns what `change` returned, also when the lock could not be dropped (see `underLock`); `change` calls no other function of the state. */
export function updateState(stateDir, change, clock, onUndropped = undefined) {
  const file = join(stateDir, STATE_FILE);
  return underLock(file, clock, () => {
    const data = using(file, () => loadOrSetAside(file, clock));
    const result = change(data);
    using(file, () => replaceWhole(file, JSON.stringify(data, null, 2), clock));
    return result;
  }, onUndropped);
}

/** Takes the lock, writes the state back as it is and drops the lock; throws `StateFileError` when any of the three fails, as the mark of a post would then be at risk. */
export function proveWritable(stateDir, clock) {
  const file = join(stateDir, STATE_FILE);
  updateState(stateDir, () => {}, clock, (error) => {
    throw new StateFileError(file, error);
  });
}
