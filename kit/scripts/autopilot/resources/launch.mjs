// Starts a command with its arguments unchanged: a program directly with no shell, and on Windows a batch file through cmd with every argument quoted for it.

import { spawn } from 'node:child_process';
import { startPlan } from '../process-tree/start.mjs';

/** The child process of `command` with `args`, in its own process group off Windows so its whole tree can be ended; throws when cmd could not carry an argument unchanged. */
export function launch(command, args = [], { cwd, env, stdio = 'inherit', platform = process.platform } = {}) {
  if (platform !== 'win32') return spawn(command, args, { cwd, env, stdio, detached: true });
  const plan = startPlan(command, args, { env: env ?? process.env, cwd: cwd ?? process.cwd(), platform });
  if (plan.refused) throw new Error(plan.refused);
  return spawn(plan.file, plan.args, { ...plan.options, cwd, env, stdio, windowsHide: true });
}
