// Finds the program file a command names on Windows the way cmd does, so a program can start with no shell and its real pid known.

import { existsSync } from 'node:fs';
import { delimiter, extname, isAbsolute, join } from 'node:path';

const DEFAULT_PATHEXT = '.com;.exe;.bat;.cmd;.vbs;.vbe;.js;.jse;.wsf;.wsh;.msc';

/** The value of the environment variable `name`, given in lower case, whatever case `env` spells it in. */
export function envValue(env, name) {
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name);
  return key ? env[key] : undefined;
}

function candidates(command, extensions) {
  const own = extname(command).toLowerCase();
  const withExtensions = extensions.map((extension) => `${command}${extension}`);
  return extensions.some((extension) => extension.toLowerCase() === own) ? [command, ...withExtensions] : withExtensions;
}

function firstHit(command, { env, cwd }) {
  const extensions = (envValue(env, 'pathext') || DEFAULT_PATHEXT).split(';').filter(Boolean);
  const names = candidates(command, extensions);
  const folders = /[\\/]/.test(command) ? [''] : [cwd, ...(envValue(env, 'path') ?? '').split(delimiter).filter(Boolean)];
  for (const folder of folders) {
    for (const name of names) {
      const full = isAbsolute(name) ? name : join(folder || cwd, name);
      if (existsSync(full)) return full;
    }
  }
  return null;
}

/** The full path of the file cmd would run for `command`: a program, a batch file or a script; null when none is found. */
export const findCommand = (command, { env = process.env, cwd = process.cwd() } = {}) => firstHit(command, { env, cwd });

/** The full path of the `.exe` that cmd would run for `command`, or null when cmd has to run it: a shim, a built-in or nothing found. */
export function findExecutable(command, { env = process.env, cwd = process.cwd() } = {}) {
  const hit = firstHit(command, { env, cwd });
  return hit && /\.exe$/i.test(hit) ? hit : null;
}
