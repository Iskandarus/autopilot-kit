// A temp folder made for one run of a command and removed at its end, with the environment that sends the command's temp files there.

import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TEMP_NAMES = ['TEMP', 'TMP', 'TMPDIR'];

/** `base` with `TEMP`, `TMP` and `TMPDIR` set to `temp`, whatever their letter case in `base`. */
export function envWithTemp(base, temp) {
  const kept = Object.entries(base).filter(([name]) => !TEMP_NAMES.includes(name.toUpperCase()));
  return { ...Object.fromEntries(kept), ...Object.fromEntries(TEMP_NAMES.map((name) => [name, temp])) };
}

/** A new folder named `prefix` under the temp folder of the caller: its `path`, the `env` of the command and `close()`, which removes it and answers what was left in it, with a last entry naming the folder itself, and `held` true, when it could not be removed. */
export function ownTempFolder(prefix, { base = process.env, remove = rmSync } = {}) {
  const path = mkdtempSync(join(tmpdir(), prefix));
  const folder = {
    path,
    env: envWithTemp(base, path),
    held: false,
    close() {
      const leftovers = readdirSync(path);
      try {
        remove(path, { recursive: true, force: true, maxRetries: 3 });
      } catch (error) {
        leftovers.push(`${path} itself, still held (${error.code})`);
        folder.held = true;
      }
      return leftovers;
    },
  };
  return folder;
}
