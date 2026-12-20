// A temp folder made for one run of a command and removed at its end, with the environment that sends the command's temp files there.

import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TEMP_NAMES = ['TEMP', 'TMP', 'TMPDIR'];

/** `base` with `TEMP`, `TMP` and `TMPDIR` set to `temp`, whatever their letter case in `base` on Windows, where a name has none. */
export function envWithTemp(base, temp, platform = process.platform) {
  const plain = (name) => (platform === 'win32' ? name.toUpperCase() : name);
  const kept = Object.entries(base).filter(([name]) => !TEMP_NAMES.includes(plain(name)));
  return { ...Object.fromEntries(kept), ...Object.fromEntries(TEMP_NAMES.map((name) => [name, temp])) };
}

/** The names in the folder `path`, none when the command removed it itself. */
function namesIn(path) {
  try {
    return readdirSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/** A new folder `prefix...` under the caller's temp folder: its `path`, the `env` of the command, and `close()`, which removes it and names what was left; `held` says it could not be removed. */
export function ownTempFolder(prefix, { base = process.env, remove = rmSync } = {}) {
  const path = mkdtempSync(join(tmpdir(), prefix));
  const folder = {
    path,
    env: envWithTemp(base, path),
    held: false,
    close() {
      const leftovers = namesIn(path);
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
