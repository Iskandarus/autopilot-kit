// Judges one command by the program it runs: the table of programs that write, read for the dialect the command is written in.

import { Unreadable } from './reasons.mjs';
import { ARCHIVES } from './table/archives.mjs';
import { FILES } from './table/files.mjs';
import { judgeGit } from './table/git.mjs';
import { PROGRAMS } from './table/programs.mjs';
import { TOOLS } from './table/tools.mjs';
import { judgeCmd, judgePowerShell } from './table/windows.mjs';

const HANDLERS = { ...FILES, ...ARCHIVES, ...PROGRAMS, ...TOOLS, git: judgeGit };

/** The name a program runs by: the last part of its path, without a Windows extension. */
export const programName = (text) => text.split(/[\\/]/).pop().replace(/\.(exe|cmd|bat|com)$/i, '');

function judgeNative(words, scope) {
  const [head, ...args] = words;
  if (head.dynamic || head.glob) throw new Unreadable();
  const label = programName(head.text);
  const name = label.toLowerCase();
  if (name.startsWith('create-')) scope.refuse(label, 'generates files');
  if (Object.hasOwn(HANDLERS, name)) HANDLERS[name](args, scope, label);
}

/** Judges the words of one command in `scope`; throws the first refusal. */
export function judgeCommand(words, scope) {
  if (scope.dialect === 'powershell') judgePowerShell(words, scope, judgeNative);
  else if (scope.dialect === 'cmd') judgeCmd(words, scope, judgeNative);
  else judgeNative(words, scope);
}
