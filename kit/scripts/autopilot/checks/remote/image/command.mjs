// The command of the check: run as an argv array with no shell, its output passed through, its whole process tree ended when its signal aborts.

import { spawn, spawnSync } from 'node:child_process';
import { constants } from 'node:os';
import { Failure, nameOf } from './failure.mjs';

const onWindows = process.platform === 'win32';

function endTree(pid) {
  if (!pid) return;
  if (onWindows) {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {}
}

/** Runs the command in `cwd` and answers its exit code, 128+n when the signal n ended it. */
export function runCommand([file, ...args], { cwd, env, signal }) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const refuse = (error) => reject(new Failure('command', `the command ${JSON.stringify(file)} could not be started (${nameOf(error)})`));
    let child;
    try {
      child = spawn(file, args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'], detached: !onWindows, windowsHide: true });
    } catch (error) {
      refuse(error);
      return;
    }
    const end = () => endTree(child.pid);
    signal.addEventListener('abort', end, { once: true });
    child.on('error', refuse);
    child.on('exit', (code, name) => {
      signal.removeEventListener('abort', end);
      resolve(code ?? 128 + constants.signals[name]);
    });
  });
}
