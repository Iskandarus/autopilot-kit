// Walks a parsed command in the order it runs: the folder each command runs in after a literal cd, its redirects, its substitutions and its words.

import { judgeCommand } from '../commands.mjs';
import { isFolder } from '../paths.mjs';
import { parseBash } from './bash-parse.mjs';
import { parseCmd } from './cmd.mjs';
import { parsePowerShell } from './powershell.mjs';

const OUTPUTS = new Set(['>', '>>', '>|', '&>', '&>>', '<>', '>&']);
const FEEDS = new Set(['<<', '<<-', '<<<']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;
const PLAIN_BEFORE = new Set([null, ';', '\n']);

const DIALECTS = {
  bash: { parse: parseBash, sinks: ['/dev/null', '/dev/stdout', '/dev/stderr'], moves: ['cd', 'pushd', 'popd'], options: /^-[LPe@]+$/ },
  powershell: { parse: parsePowerShell, sinks: ['$null'], moves: ['cd', 'chdir', 'sl', 'set-location', 'pushd', 'push-location', 'popd', 'pop-location'], options: /^-/ },
  cmd: { parse: parseCmd, sinks: ['nul', 'nul:'], moves: ['cd', 'chdir', 'pushd', 'popd'], options: /^\/d$/i },
};

const isSink = (word, dialect) => DIALECTS[dialect].sinks.includes(dialect === 'bash' ? word.raw : word.raw.toLowerCase());

/** The words of a command without the environment assignments before it. */
export function withoutAssignments(words) {
  const first = words.findIndex((word) => !ASSIGNMENT.test(word.raw));
  return first < 0 ? [] : words.slice(first);
}

/** Judges a command of the scope's dialect; throws the first refusal. */
export function readCommand(text, scope) {
  walkList(DIALECTS[scope.dialect].parse(text), scope);
}

function judgeSubs(words, scope) {
  for (const word of words) for (const sub of word.subs ?? []) readCommand(sub, scope.with({ fed: false }));
}

function judgeRedirects(redirects, scope) {
  for (const redirect of redirects) {
    judgeSubs([redirect, ...(redirect.target ? [redirect.target] : [])], scope);
    if (!OUTPUTS.has(redirect.op)) continue;
    const { target } = redirect;
    if (redirect.op === '>&' && !target.dynamic && /^(\d+|-)$/.test(target.text)) continue;
    if (isSink(target, scope.dialect)) continue;
    scope.redirect(target);
  }
}

function visit(command, scope, piped) {
  judgeSubs(command.words ?? [], scope);
  judgeRedirects(command.redirects, scope);
  if (command.kind === 'subshell') walkList(command.list, scope.with({}));
  else if (command.kind === 'group') walkList(command.list, scope);
  else if (command.kind === 'simple') {
    const fed = piped || command.redirects.some((redirect) => FEEDS.has(redirect.op));
    const words = scope.dialect === 'bash' ? withoutAssignments(command.words) : command.words;
    if (words.length > 0) judgeCommand(words, scope.with({ fed }));
  }
}

/** Where a lone cd moves: undefined for any other command, null when the folder cannot be known. */
function moveOf(command, scope) {
  if (command.kind !== 'simple' || command.redirects.length > 0) return undefined;
  const { moves, options } = DIALECTS[scope.dialect];
  const [head, ...args] = withoutAssignments(command.words);
  const name = head?.text.toLowerCase();
  if (!head || head.quoted || head.dynamic || !moves.includes(scope.dialect === 'bash' ? head.text : name)) return undefined;
  const operands = args.filter((word) => !options.test(word.text));
  if (name.startsWith('pop') || operands.length !== 1 || operands[0].text === '-') return null;
  return scope.folder(operands[0]);
}

const settled = (scope, folder) => (folder !== null && isFolder(scope.place, folder) ? folder : null);

/** Judges every command of `list`, moving `scope.cwd` as a literal cd does; throws the first refusal. */
export function walkList(list, scope) {
  let chain;
  let previous = null;
  for (const { pipeline, sep, conditional } of list) {
    const alone = pipeline.length === 1;
    pipeline.forEach((command, index) => visit(command, alone ? scope : scope.with({}), index > 0));
    const move = alone ? moveOf(pipeline[0], scope) : undefined;
    if (move !== undefined && sep !== '&') {
      const plain = !conditional && chain === undefined && PLAIN_BEFORE.has(previous);
      if (!plain || sep === '||') [scope.cwd, chain] = [null, undefined];
      else if (sep === '&&') [scope.cwd, chain] = [move, move];
      else scope.cwd = settled(scope, move);
    } else if (chain !== undefined && sep !== '&&') {
      scope.cwd = sep === '||' ? null : settled(scope, chain);
      chain = undefined;
    }
    previous = sep;
  }
}
