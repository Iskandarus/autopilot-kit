// Starts a command with its arguments unchanged: a program directly with no shell, and on Windows a batch file through cmd with every argument quoted for it.

import { spawn } from 'node:child_process';
import { findCommand } from '../process-tree/executable.mjs';

const CMD_META = /([()\][%!^"`<>&|;, *?])/g;
const CMD_SHIM = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i;

const caretCommand = (command) => command.replace(CMD_META, '^$1');

/** One argument quoted for the C runtime and then caret-escaped for cmd; twice for a shim that hands its arguments to cmd again. */
function caretArgument(argument, twice) {
  let quoted = String(argument).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  quoted = `"${quoted}"`.replace(CMD_META, '^$1');
  return twice ? quoted.replace(CMD_META, '^$1') : quoted;
}

/** The child process of `command` with `args`, in its own process group off Windows so its whole tree can be ended. */
export function launch(command, args = [], { cwd, env, stdio = 'inherit', platform = process.platform } = {}) {
  if (platform !== 'win32') return spawn(command, args, { cwd, env, stdio, detached: true });
  const found = findCommand(command, { env: env ?? process.env, cwd: cwd ?? process.cwd() });
  if (found && /\.exe$/i.test(found)) return spawn(found, args, { cwd, env, stdio, windowsHide: true });
  const program = found ?? command;
  const twice = CMD_SHIM.test(program);
  const line = [caretCommand(program), ...args.map((argument) => caretArgument(argument, twice))].join(' ');
  return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { cwd, env, stdio, windowsHide: true, windowsVerbatimArguments: true });
}
