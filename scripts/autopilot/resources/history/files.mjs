// Reading and writing the machine's shared files while other processes hold them for a moment.

import { closeSync, fstatSync, fsyncSync, openSync, readFileSync, readSync, writeSync } from 'node:fs';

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

/** Runs `action` a single time, in place of `retried` for a step that a later call makes good. */
export const once = (action) => action();

/** What `read` answers, run by `attempt`, or null when the file does not exist. */
function ifThere(read, attempt) {
  try {
    return attempt(read);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** What `action` answers; an error of it that names no path, as one of an open file, gets `file`. */
export function naming(file, action) {
  try {
    return action();
  } catch (error) {
    error.path ??= file;
    throw error;
  }
}

export const readText = (file, attempt = retried) => ifThere(() => readFileSync(file, 'utf8'), attempt);

/** The bytes of `file` from `from` to its end as it stands, a negative `from` counted back from the end; null when it does not exist. */
export function readFrom(file, from = 0, attempt = retried) {
  return ifThere(() => naming(file, () => {
    const fd = openSync(file, 'r');
    try {
      const { size } = fstatSync(fd);
      const start = from < 0 ? Math.max(0, size + from) : Math.min(from, size);
      const bytes = Buffer.alloc(size - start);
      let read = 0;
      while (read < bytes.length) {
        const count = readSync(fd, bytes, read, bytes.length - read, start + read);
        if (count === 0) break;
        read += count;
      }
      return bytes.subarray(0, read);
    } finally {
      closeSync(fd);
    }
  }), attempt);
}

/** Appends `bytes` to `file`: only the opening is run by `attempt`, so bytes once written are never written again. */
export function appendOnce(file, bytes, { flush = false, attempt = retried } = {}) {
  const fd = attempt(() => openSync(file, 'a'));
  naming(file, () => {
    try {
      for (let written = 0; written < bytes.length;) written += writeSync(fd, bytes, written);
      if (flush) fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  });
}
