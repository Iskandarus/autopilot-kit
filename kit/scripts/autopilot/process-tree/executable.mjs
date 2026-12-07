// Finds the program file a command names on Windows the way cmd does, so the supervisor can start it with no shell and know its real pid.

import { existsSync } from 'node:fs';
import { delimiter, extname, isAbsolute, join } from 'node:path';

const DEFAULT_PATHEXT = '.com;.exe;.bat;.cmd;.vbs;.vbe;.js;.jse;.wsf;.wsh;.msc';
const NEEDS_SHELL = /[\s"%&|<>^()!]/;

function valueOf(env, name) {
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name);
  return key ? env[key] : undefined;
}

function candidates(command, extensions) {
  const own = extname(command).toLowerCase();
  const withExtensions = extensions.map((extension) => `${command}${extension}`);
  return extensions.some((extension) => extension.toLowerCase() === own) ? [command, ...withExtensions] : withExtensions;
}

function firstHit(command, { env, cwd }) {
  const extensions = (valueOf(env, 'pathext') || DEFAULT_PATHEXT).split(';').filter(Boolean);
  const names = candidates(command, extensions);
  const folders = /[\\/]/.test(command) ? [''] : [cwd, ...(valueOf(env, 'path') ?? '').split(delimiter).filter(Boolean)];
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

/** The full path of the `.exe` that cmd would run for `command`, or null when the shell has to run it: a shim, a built-in, nothing found, or an argument cmd would read differently. */
export function findExecutable(command, { args = [], env = process.env, cwd = process.cwd() } = {}) {
  if (args.some((arg) => NEEDS_SHELL.test(arg) || arg === '')) return null;
  const hit = firstHit(command, { env, cwd });
  return hit && /\.exe$/i.test(hit) ? hit : null;
}
