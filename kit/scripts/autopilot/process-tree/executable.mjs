// Finds the program file a command names on Windows, so the supervisor can start it with no shell and know its real pid.

import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

function pathOf(env) {
  const key = Object.keys(env).find((name) => name.toLowerCase() === 'path');
  return key ? env[key] : '';
}

/** The full path of the `.exe` that `command` names, or null when it names a shim, a built-in or nothing found. */
export function findExecutable(command, { env = process.env, cwd = process.cwd() } = {}) {
  const file = /\.exe$/i.test(command) ? command : `${command}.exe`;
  if (/[\/]/.test(command)) {
    const full = isAbsolute(file) ? file : join(cwd, file);
    return existsSync(full) ? full : null;
  }
  for (const folder of [cwd, ...pathOf(env).split(delimiter)]) {
    if (!folder) continue;
    const full = join(folder, file);
    if (existsSync(full)) return full;
  }
  return null;
}
