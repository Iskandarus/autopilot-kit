// The fixture of the state file's tests: a state folder of its own, a clock that moves only in `wait`, another writer that holds the lock, and file system calls that fail when a test says so.

import { TEMP } from '../../support/temp.mjs';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { dropLock, takeLock } from '../../../resources/store.mjs';

export const C1 = 'c1'.repeat(20);
export const C2 = 'c2'.repeat(20);
export const T1 = '1a'.repeat(20);

export function stateFolder(text) {
  const stateDir = fs.mkdtempSync(join(TEMP, 'state-'));
  const file = join(stateDir, 'service.json');
  if (text !== undefined) fs.writeFileSync(file, text);
  return { stateDir, file, text: () => fs.readFileSync(file, 'utf8'), json: () => JSON.parse(fs.readFileSync(file, 'utf8')), names: () => fs.readdirSync(stateDir).sort() };
}

/** A clock that starts at the real time and moves only in `wait`, which then calls `onWait` with the number of waits so far. */
export function stateClock(onWait = () => {}) {
  const start = Date.now();
  let time = start;
  let waits = 0;
  return {
    now: () => time,
    wait(ms) {
      time += ms;
      waits += 1;
      onWait(waits);
    },
    passed: () => time - start,
  };
}

/** Another writer that holds the lock of `stateDir` and has read the file; the call writes the file with `change` applied and drops the lock. */
export function otherWriter({ stateDir, file }) {
  const lock = `${file}.lock`;
  fs.mkdirSync(stateDir, { recursive: true });
  const nonce = takeLock(lock);
  const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return (change) => {
    change(data);
    fs.writeFileSync(`${file}.other`, JSON.stringify(data));
    fs.renameSync(`${file}.other`, file);
    dropLock(lock, nonce);
  };
}

/** Puts `make(original)` in the place of the function `name` of node:fs until the test `t` ends. */
export function replaceFs(t, name, make) {
  const original = fs[name];
  const put = (value) => {
    fs[name] = value;
    syncBuiltinESMExports();
  };
  put(make(original));
  t.after(() => put(original));
}

export const failure = (code) => Object.assign(new Error(`${code}: the file is held by another process`), { code });
