// The files of the machine's shared resources: the state, changed only under a lock and replaced whole through a temp file, and the history, written under the same lock.

import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { alive as pidAlive } from '../process-tree/end.mjs';
import { BUSY, jitter, pause, readText, retried } from './history/files.mjs';
import { openHistory } from './history/history.mjs';

export const STATE_FILE = 'resources-in-use.json';
const LOCK_SUFFIX = '.lock';
export const LOCK_WAIT_MS = 75000;
const LOCK_STALE_MS = 10000;
const LIVE_LOCK_STALE_MS = 60000;
const NONCE = /^[0-9a-f]{16}$/;
const EMPTY_ATTEMPTS = 5;
const EMPTY_PAUSE_MS = 50;
const BROKEN_WINDOW_MS = LOCK_WAIT_MS;
const BROKEN_PAUSE_MS = 250;

export const resourcesDir = (env = process.env) => env.AUTOPILOT_RESOURCES_DIR || join(homedir(), '.claude');

const listeners = new Map();

/** Calls `listener` after every write of the state in `dir` by this process; returns the call that stops it. */
export function onWrite(dir, listener) {
  if (!listeners.has(dir)) listeners.set(dir, new Set());
  listeners.get(dir).add(listener);
  return () => listeners.get(dir)?.delete(listener);
}

/** Reads a lock or claim file: its identity and whether it is gone, or null when it does not exist. */
function inspectLock(file, now) {
  let text;
  let stats;
  try {
    text = readFileSync(file, 'utf8');
    stats = statSync(file);
  } catch {
    return null;
  }
  let owner = {};
  try {
    owner = JSON.parse(text) ?? {};
  } catch {}
  const age = now() - stats.mtimeMs;
  const gone = Number.isInteger(owner.pid) ? !pidAlive(owner.pid) || age > LIVE_LOCK_STALE_MS : age > LOCK_STALE_MS;
  const identity = NONCE.test(owner.nonce) ? owner.nonce : `${stats.ino}-${Math.round(stats.mtimeMs)}-${stats.size}`;
  return { identity, gone };
}

function createOwned(file, owner) {
  const fd = openSync(file, 'wx');
  try {
    writeSync(fd, JSON.stringify(owner));
  } finally {
    closeSync(fd);
  }
}

/** Removes the gone lock of `identity` when this taker wins its claim and the lock still has that identity; true when it was removed. */
function removeGoneLock(lock, identity, now) {
  const claims = [];
  for (;;) {
    const claim = `${lock}.${identity}.${claims.length}.claim`;
    try {
      createOwned(claim, { pid: process.pid });
      claims.push(claim);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST' || !inspectLock(claim, now)?.gone) return false;
      claims.push(claim);
    }
  }
  let removed = false;
  try {
    if (inspectLock(lock, now)?.identity === identity) {
      unlinkSync(lock);
      removed = true;
    }
  } catch {}
  for (const claim of removed ? claims : claims.slice(-1)) {
    try {
      unlinkSync(claim);
    } catch {}
  }
  return removed;
}

/** Takes the lock, calling `wait(ms, since)` with the start of this wait while another holds it; a gone owner's lock is removed by one taker only. */
export function takeLock(lock, { now = Date.now, wait = pause, onGone = () => {} } = {}) {
  const since = now();
  const deadline = since + LOCK_WAIT_MS;
  const nonce = randomBytes(8).toString('hex');
  for (;;) {
    try {
      createOwned(lock, { pid: process.pid, nonce });
      return nonce;
    } catch (error) {
      if (error.code !== 'EEXIST' && !BUSY.includes(error.code)) throw error;
    }
    const seen = inspectLock(lock, now);
    if (seen?.gone) {
      onGone();
      if (removeGoneLock(lock, seen.identity, now)) continue;
    }
    if (now() > deadline) throw new Error(`the lock ${lock} was still held after ${LOCK_WAIT_MS / 1000} s`);
    wait(jitter(), since);
  }
}

function lockNonce(lock) {
  let text;
  try {
    text = readFileSync(lock, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
  try {
    return JSON.parse(text)?.nonce;
  } catch {
    return undefined;
  }
}

export function dropLock(lock, nonce) {
  retried(() => {
    if (lockNonce(lock) !== nonce) return;
    try {
      unlinkSync(lock);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  });
}

/** The entries of the state, read again while a writer outside the lock leaves it empty or half written; an absent file is an empty state, one that stays not JSON for the whole window is an error. */
function readEntries(file, { now, wait }) {
  const deadline = now() + BROKEN_WINDOW_MS;
  for (let attempt = 1; ; attempt += 1) {
    const text = readText(file);
    if (text === null) return [];
    const empty = text.trim() === '';
    try {
      if (empty && attempt < EMPTY_ATTEMPTS) throw new SyntaxError('empty');
      const entries = empty ? [] : JSON.parse(text);
      if (!Array.isArray(entries)) throw new Error(`${file} does not hold a JSON array`);
      return entries;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      if (!empty && now() >= deadline) throw new Error(`${file} is not JSON: ${error.message}`);
      wait(empty ? EMPTY_PAUSE_MS : BROKEN_PAUSE_MS);
    }
  }
}

function writeEntries(file, entries) {
  const text = `${JSON.stringify(entries, null, 2)}\n`;
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(temp, text);
    try {
      retried(() => renameSync(temp, file));
    } catch {
      retried(() => writeFileSync(file, text));
    }
  } finally {
    try {
      unlinkSync(temp);
    } catch {}
  }
}

/** Appends the `lines` of a place to `history` in `dir`, or says in one line on stderr why they were not written: the history never stops a place. */
function appendOfPlace(history, lines, dir) {
  try {
    history.append(lines);
  } catch (error) {
    process.stderr.write(`resources history: a line of a place was not written: ${error.code ?? error.message} at ${error.dest ?? error.path ?? dir}\n`);
  }
}

/** The recent lines of `history`, or none when it cannot be read. */
function readable(history) {
  try {
    return history.recent();
  } catch {
    return [];
  }
}

/** The state and history files of `dir`, on the given clock and synchronous pause. */
export function openStore(dir, { now = Date.now, wait = pause } = {}) {
  const stateFile = join(dir, STATE_FILE);
  const lock = `${stateFile}${LOCK_SUFFIX}`;
  const history = openHistory(dir, { now });
  return {
    dir,
    stateFile,
    read: () => readEntries(stateFile, { now, wait }),
    /** The recent lines of the history, oldest first: the two newest months and what the single file holds beyond them; none when it cannot be read. */
    history: () => readable(history),
    /** Appends history lines under the lock, with no need for a readable state. */
    log(lines) {
      mkdirSync(dir, { recursive: true });
      const nonce = takeLock(lock, { now, wait });
      try {
        history.append(lines);
      } finally {
        dropLock(lock, nonce);
      }
    },
    /** Calls `change(entries)` under the lock; when it returns `{ entries, lines }`, writes the entries whole and appends the history lines. */
    update(change) {
      mkdirSync(dir, { recursive: true });
      const nonce = takeLock(lock, { now, wait });
      let result;
      try {
        result = change(readEntries(stateFile, { now, wait }));
        if (result?.entries) writeEntries(stateFile, result.entries);
        if (result?.lines?.length) appendOfPlace(history, result.lines, dir);
      } finally {
        dropLock(lock, nonce);
      }
      if (result?.entries) for (const listener of [...(listeners.get(dir) ?? [])]) listener();
      return result;
    },
  };
}
