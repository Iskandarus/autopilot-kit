// Walks a parsed command in the order it runs: the folder each command runs in after a literal cd, its redirects, its substitutions and its words.

import { judgeCommand } from '../commands.mjs';
import { isFolder } from '../paths.mjs';
import { parseBash } from './bash-parse.mjs';
import { parseCmd } from './cmd.mjs';
import { commandWords, movedBy } from './moves.mjs';
import { parsePowerShell } from './powershell.mjs';

const OUTPUTS = new Set(['>', '>>', '>|', '&>', '&>>', '<>', '>&']);
const FEEDS = new Set(['<<', '<<-', '<<<']);
const PLAIN_BEFORE = new Set([null, ';', '\n']);

const DIALECTS = {
  bash: { parse: parseBash, sinks: ['/dev/null', '/dev/stdout', '/dev/stderr'] },
  powershell: { parse: parsePowerShell, sinks: ['$null'] },
  cmd: { parse: parseCmd, sinks: ['nul', 'nul:'] },
};

const isSink = (word, dialect) => DIALECTS[dialect].sinks.includes(dialect === 'bash' ? word.raw : word.raw.toLowerCase());

/** Judges a command of the scope's dialect; throws the first refusal. */
export function readCommand(text, scope) {
  if (scope.dialect === 'bash' && /CDPATH/.test(text)) scope.cdpath = true;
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

function walkGroup(list, scope, fed) {
  const outer = scope.fed;
  scope.fed = fed;
  try {
    walkList(list, scope);
  } finally {
    scope.fed = outer;
  }
}

function visit(command, scope, piped) {
  judgeSubs(command.words ?? [], scope);
  judgeRedirects(command.redirects, scope);
  const fed = piped || scope.fed || command.redirects.some((redirect) => FEEDS.has(redirect.op));
  if (command.kind === 'subshell') walkList(command.list, scope.with({ fed }));
  else if (command.kind === 'group') walkGroup(command.list, scope, fed);
  else if (command.kind === 'simple') {
    const words = commandWords(command, scope.dialect);
    if (words.length > 0) judgeCommand(words, scope.with({ fed }));
  }
}

const moveOf = (command, scope) => (command.kind === 'simple' ? movedBy(commandWords(command, scope.dialect), scope) : undefined);

const settled = (scope, folder) => (folder !== null && isFolder(scope.place, folder) ? folder : null);

/** Judges every command of `list`, moving `scope.cwd` as a literal cd does; throws the first refusal. */
export function walkList(list, scope) {
  let chain;
  let before;
  let previous = null;
  for (const { pipeline, sep, conditional } of list) {
    const alone = pipeline.length === 1 && sep !== '&';
    pipeline.forEach((command, index) => visit(command, alone ? scope : scope.with({}), index > 0));
    const move = pipeline.length === 1 ? moveOf(pipeline[0], scope) : undefined;
    if (move !== undefined && sep !== '&') {
      const plain = !conditional && chain === undefined && PLAIN_BEFORE.has(previous);
      if (!plain || sep === '||') [scope.cwd, chain] = [null, undefined];
      else if (sep === '&&') [before, scope.cwd, chain] = [scope.cwd, move, move];
      else scope.cwd = settled(scope, move);
    } else if (chain !== undefined && sep !== '&&') {
      scope.cwd = sep === '||' ? null : sep === '&' ? before : settled(scope, chain);
      chain = undefined;
    }
    previous = sep;
  }
}
