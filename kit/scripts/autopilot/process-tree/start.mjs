// How a command starts with every argument unchanged and no shell option: a program directly, and on Windows a batch file, a built-in or a name not found through one explicit cmd line.

import { envValue, findCommand } from './executable.mjs';

const CMD_META = /([()\][%!^"`<>&|;, *?])/g;
const CMD_SHIM = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i;
const LINE_BREAK_OR_NUL = /[\r\n\0]/;

const caret = (text) => text.replace(CMD_META, '^$1');
const percentsIn = (text) => (text.match(/%/g) ?? []).length;

/** One argument quoted for the C runtime with each inner quote doubled, so cmd never leaves the quotes, and the backslashes before a quote or the end doubled. */
export const quoteForBatch = (argument) => `"${String(argument).replace(/(\\*)"/g, '$1$1""').replace(/(\\*)$/, '$1$1')}"`;

/** One argument quoted and caret-escaped for the cmd line, twice for a shim that hands its arguments to cmd again. */
export function caretArgument(argument, twice = false) {
  const once = caret(quoteForBatch(argument));
  return twice ? caret(once) : once;
}

/** The one-line reason cmd cannot carry the line of `program` with `args` unchanged, or null. */
function refusalOf(program, args) {
  if (LINE_BREAK_OR_NUL.test(program)) return `the command ${JSON.stringify(program)} holds a line break or a NUL, which cmd cannot run; nothing was started`;
  if (percentsIn(program) >= 2) return `the command ${JSON.stringify(program)} holds a pair of % signs, which cmd would expand; nothing was started`;
  let percents = percentsIn(program);
  for (const argument of args.map(String)) {
    const named = JSON.stringify(argument);
    if (LINE_BREAK_OR_NUL.test(argument)) return `the argument ${named} holds a line break or a NUL, which cmd cannot pass to ${program}; nothing was started`;
    const own = percentsIn(argument);
    percents += own;
    if (own >= 2) return `the argument ${named} holds a pair of % signs, which cmd would expand on the way to ${program}; nothing was started`;
    if (percents >= 2) return `the argument ${named} closes a pair of % signs with an earlier part of the line, which cmd would expand on the way to ${program}; nothing was started`;
  }
  return null;
}

function throughCmd(program, args, env) {
  const refused = refusalOf(program, args);
  if (refused) return { refused };
  const twice = CMD_SHIM.test(program);
  const line = [caret(program), ...args.map((argument) => caretArgument(argument, twice))].join(' ');
  const file = envValue(env, 'comspec') || process.env.ComSpec || 'cmd.exe';
  return { file, args: ['/d', '/s', '/c', `"${line}"`], options: { windowsVerbatimArguments: true } };
}

/**
 * How to spawn `command` with `args`: `{ file, args, options }` to pass to spawn with the caller's own options added, or `{ refused }` with a one-line reason when nothing may start.
 * On Windows an `.exe` found as cmd would find it starts directly; anything else goes through `cmd.exe /d /s /c`. Elsewhere the command starts as given.
 */
export function startPlan(command, args = [], { env = process.env, cwd = process.cwd(), platform = process.platform } = {}) {
  if (platform !== 'win32') return { file: command, args: [...args], options: {} };
  const found = findCommand(command, { env, cwd });
  if (found && /\.exe$/i.test(found)) return { file: found, args: [...args], options: {} };
  return throughCmd(found ?? command, args, env);
}
