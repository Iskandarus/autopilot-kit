// Where a command moves the folder of the shell that runs it: the literal cd the walker follows, and the forms it cannot follow, which leave the folder unknown.

import { hostForm } from '../paths.mjs';
import { parseBash } from './bash-parse.mjs';

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;

const MOVES = {
  bash: { names: ['cd', 'pushd', 'popd'], options: /^-[LPe@]+$/, prefixes: ['builtin', 'command', 'time', 'exec'], here: ['source', '.'] },
  powershell: { names: ['cd', 'chdir', 'sl', 'set-location', 'pushd', 'push-location', 'popd', 'pop-location'], options: /^-/, prefixes: ['&'], here: ['.'] },
  cmd: { names: ['cd', 'chdir', 'pushd', 'popd'], options: /^\/d$/i, prefixes: [], here: ['call'] },
};

/** The words a simple command runs: in bash, without the environment assignments before it. */
export function commandWords(command, dialect) {
  if (dialect !== 'bash') return command.words;
  const first = command.words.findIndex((word) => !ASSIGNMENT.test(word.raw));
  return first < 0 ? [] : command.words.slice(first);
}

const nameOf = (word, dialect) => (dialect === 'bash' ? word.text : word.text.toLowerCase());

const searchesCdpath = (scope, text) => !scope.place.path.isAbsolute(hostForm(scope.place, text)) && !/^\.\.?([\\/]|$)/.test(text);

/** Whether a bash list may move the shell that runs it, outside its subshells. */
function listMoves(list, scope) {
  return list.some(({ pipeline }) => pipeline.length === 1 && commandMoves(pipeline[0], scope));
}

function commandMoves(command, scope) {
  if (command.kind === 'group') return listMoves(command.list, scope);
  return command.kind === 'simple' && movedBy(commandWords(command, 'bash'), scope) !== undefined;
}

function evalMoves(words, scope) {
  if (words.some((word) => word.dynamic)) return true;
  try {
    return listMoves(parseBash(words.map((word) => word.text).join(' ')), scope.with({ dialect: 'bash' }));
  } catch {
    return true;
  }
}

/** Whether a command that is not a literal cd may still move the folder: a cd behind a prefix or quotes, eval, or a script run in this shell. */
function hidesMove(words, scope) {
  const { names, prefixes, here } = MOVES[scope.dialect];
  for (let index = 0; index < words.length; ) {
    const name = nameOf(words[index], scope.dialect);
    if (names.includes(name) || here.includes(name)) return true;
    if (scope.dialect === 'bash' && name === 'eval') return evalMoves(words.slice(index + 1), scope);
    if (!prefixes.includes(name)) return false;
    index += 1;
    for (; index < words.length && /^-./.test(words[index].text); index += 1) if (name === 'command' && /^-\w*[vV]/.test(words[index].text)) return false;
  }
  return false;
}

/** Where the command of `words` moves the folder: undefined when it stays, null when it cannot be known. */
export function movedBy(words, scope) {
  const [head, ...args] = words;
  if (!head) return undefined;
  const { names, options } = MOVES[scope.dialect];
  const name = nameOf(head, scope.dialect);
  if (head.quoted || head.dynamic || !names.includes(name)) return hidesMove(words, scope) ? null : undefined;
  const operands = args.filter((word) => !options.test(word.text));
  if (name.startsWith('pop') || operands.length !== 1 || operands[0].text === '-') return null;
  if (scope.dialect === 'bash' && scope.cdpath && searchesCdpath(scope, operands[0].text)) return null;
  return scope.folder(operands[0]);
}
