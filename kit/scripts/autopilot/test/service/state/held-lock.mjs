// The state file as other processes spoil it for a step: a lock held past the wait of any writer on a fake clock, a lock that cannot be removed, and a file no read gets through to.

import fs from 'node:fs';
import { join } from 'node:path';
import { dropLock, takeLock } from '../../../resources/store.mjs';
import { failure, replaceFs } from './support.mjs';

const WAIT_STEP_MS = 5000;

export const LOCK_HELD = /service\.json\.lock was still held after 75 s/;

/** A lock of the state in `stateDir` that stays fresh from `hold()` to `release()`, with the `clock` the steps wait for it on. */
export function heldLock({ stateDir }) {
  const lock = join(stateDir, 'service.json.lock');
  let time = Date.now();
  let nonce = null;
  const refresh = () => {
    if (nonce) fs.utimesSync(lock, time / 1000, time / 1000);
  };
  return {
    clock: {
      now: () => time,
      wait() {
        time += WAIT_STEP_MS;
        refresh();
      },
    },
    hold() {
      fs.mkdirSync(stateDir, { recursive: true });
      nonce = takeLock(lock);
      refresh();
    },
    release() {
      dropLock(lock, nonce);
      nonce = null;
    },
  };
}

/** Makes the next removal of the lock of `stateDir` fail, with the test `t`'s console.warn muted; every later removal works. */
export function undroppedLock(t, { stateDir }) {
  const lock = join(stateDir, 'service.json.lock');
  let failed = false;
  t.mock.method(console, 'warn', () => {});
  replaceFs(t, 'unlinkSync', (original) => (path, ...rest) => {
    if (path !== lock || failed) return original(path, ...rest);
    failed = true;
    throw failure('EIO');
  });
}

/** Makes every read of the state file in `stateDir` answer EBUSY until the test `t` ends. */
export function busyState(t, { stateDir }) {
  const file = join(stateDir, 'service.json');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(file, '{}');
  replaceFs(t, 'readFileSync', (original) => (path, ...rest) => {
    if (path === file) throw failure('EBUSY');
    return original(path, ...rest);
  });
}
