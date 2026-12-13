// Reading and writing the machine's shared files while other processes hold them for a moment.

import { readFileSync } from 'node:fs';

export const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
const RETRY_MS = 3000;

export const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export const jitter = () => 5 + Math.floor(Math.random() * 15);

/** Runs `action` again while the file system answers busy, up to a few seconds. */
export function retried(action) {
  const deadline = Date.now() + RETRY_MS;
  for (;;) {
    try {
      return action();
    } catch (error) {
      if (!BUSY.includes(error.code) || Date.now() > deadline) throw error;
      pause(jitter());
    }
  }
}

/** What `read` answers, tried again while busy, or null when the file does not exist. */
function ifThere(read) {
  try {
    return retried(read);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export const readText = (file) => ifThere(() => readFileSync(file, 'utf8'));
