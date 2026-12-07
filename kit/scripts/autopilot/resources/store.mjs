// The files of the machine's shared resources: the state, changed only under a lock and replaced whole through a temp file, and the history, appended under the same lock.

import { randomBytes } from 'node:crypto';
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { alive as pidAlive } from '../process-tree/end.mjs';

export const STATE_FILE = 'resources-in-use.json';
export const HISTORY_FILE = 'resources-history.jsonl';
const LOCK_SUFFIX = '.lock';
const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
const LOCK_WAIT_MS = 15000;
const LOCK_STALE_MS = 10000;
const RETRY_MS = 3000;
const UNREADABLE_ATTEMPTS = 5;
const UNREADABLE_PAUSE_MS = 50;

export const resourcesDir = (env = process.env) => env.AUTOPILOT_RESOURCES_DIR || join(homedir(), '.claude');

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const jitter = () => 5 + Math.floor(Math.random() * 15);

/** Runs `action` again while the file system answers busy, up to a few seconds. */
function retried(action, codes = BUSY) {
  const deadline = Date.now() + RETRY_MS;
  for (;;) {
    try {
      return action();
    } catch (error) {
      if (!codes.includes(error.code) || Date.now() > deadline) throw error;
      pause(jitter());
    }
  }
}

const listeners = new Map();

/** Calls `listener` after every write of the state in `dir` by this process; returns the call that stops it. */
export function onWrite(dir, listener) {
  if (!listeners.has(dir)) listeners.set(dir, new Set());
  listeners.get(dir).add(listener);
  return () => listeners.get(dir)?.delete(listener);
}

function lockOwnerGone(lock) {
  try {
    const { pid } = JSON.parse(readFileSync(lock, 'utf8'));
    if (Number.isInteger(pid) && !pidAlive(pid)) return true;
  } catch {}
  try {
    return Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS;
  } catch {
    return false;
  }
}

function takeLock(lock) {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      const fd = openSync(lock, 'wx');
      writeSync(fd, JSON.stringify({ pid: process.pid }));
      closeSync(fd);
      return;
    } catch (error) {
      if (error.code !== 'EEXIST' && !BUSY.includes(error.code)) throw error;
    }
    if (lockOwnerGone(lock)) {
      try {
        unlinkSync(lock);
      } catch {}
      continue;
    }
    if (Date.now() > deadline) throw new Error(`the lock ${lock} was still held after ${LOCK_WAIT_MS / 1000} s`);
    pause(jitter());
  }
}

function dropLock(lock) {
  retried(() => {
    try {
      unlinkSync(lock);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  });
}

function readText(file) {
  try {
    return retried(() => readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** The entries of the state, read again for a moment while a writer outside the lock leaves it empty or half written; an absent file is an empty state, one that stays unreadable is an error. */
function readEntries(file) {
  for (let attempt = 1; ; attempt += 1) {
    const text = readText(file);
    if (text === null) return [];
    try {
      if (text.trim() === '' && attempt < UNREADABLE_ATTEMPTS) throw new SyntaxError('empty');
      const entries = text.trim() === '' ? [] : JSON.parse(text);
      if (!Array.isArray(entries)) throw new Error(`${file} does not hold a JSON array`);
      return entries;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      if (attempt >= UNREADABLE_ATTEMPTS) throw new Error(`${file} is not JSON: ${error.message}`);
      pause(UNREADABLE_PAUSE_MS);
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

/** The state and history files of `dir`. */
export function openStore(dir) {
  const stateFile = join(dir, STATE_FILE);
  const historyFile = join(dir, HISTORY_FILE);
  const lock = `${stateFile}${LOCK_SUFFIX}`;
  return {
    dir,
    stateFile,
    read: () => readEntries(stateFile),
    /** Calls `change(entries)` under the lock; when it returns `{ entries, lines }`, writes the entries whole and appends the history lines. */
    update(change) {
      mkdirSync(dir, { recursive: true });
      takeLock(lock);
      let result;
      try {
        result = change(readEntries(stateFile));
        if (result?.entries) writeEntries(stateFile, result.entries);
        if (result?.lines?.length) retried(() => appendFileSync(historyFile, result.lines.map((line) => `${JSON.stringify(line)}\n`).join('')));
      } finally {
        dropLock(lock);
      }
      if (result?.entries) for (const listener of [...(listeners.get(dir) ?? [])]) listener();
      return result;
    },
  };
}
