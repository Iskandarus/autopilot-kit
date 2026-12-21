// The writers of PowerShell and cmd.exe: cmdlets with their aliases, Invoke-Expression, the [IO.File]:: and New-Object stream writers, module installs and the cmd builtins that change files.

import { Unreadable } from '../reasons.mjs';
import { RUN_TIME, literal } from '../scope.mjs';

const PATH_PARAMETERS = ['path', 'literalpath', 'pspath', 'lp', 'filepath', 'destination', 'destinationpath', 'outfile', 'newname', 'name'];
const VALUES = new Set(['value', 'encoding', 'itemtype', 'type', 'filter', 'include', 'exclude', 'erroraction', 'ea', 'warningaction', 'wa', 'inputobject', 'width', 'delimiter', 'credential', 'uri', 'method', 'body', 'headers', 'contenttype', 'compressionlevel', 'variable', 'stream', 'target']);
const SWITCHES = new Set(['force', 'recurse', 'append', 'noclobber', 'nonewline', 'passthru', 'whatif', 'confirm', 'verbose', 'debug', 'asbytestream', 'usebasicparsing', 'notypeinformation', 'wait', 'update', 'raw']);

const ALIASES = {
  rm: 'remove-item', del: 'remove-item', erase: 'remove-item', rd: 'remove-item', rmdir: 'remove-item', ri: 'remove-item',
  mv: 'move-item', move: 'move-item', mi: 'move-item', cp: 'copy-item', copy: 'copy-item', cpi: 'copy-item', ren: 'rename-item', rni: 'rename-item',
  sc: 'set-content', ac: 'add-content', clc: 'clear-content', ni: 'new-item', mkdir: 'new-item', md: 'new-item', si: 'set-item', epcsv: 'export-csv',
  tee: 'tee-object', iex: 'invoke-expression', iwr: 'invoke-webrequest', curl: 'invoke-webrequest', wget: 'invoke-webrequest', irm: 'invoke-restmethod',
  saps: 'start-process', start: 'start-process',
};

const CMDLETS = {
  'set-content': { at: [0] }, 'add-content': { at: [0] }, 'clear-content': { at: [0] }, 'out-file': { at: [0] }, 'new-item': { at: [0] },
  'remove-item': { at: [0] }, 'set-item': { at: [0] }, 'export-csv': { at: [0] }, 'export-clixml': { at: [0] }, 'start-transcript': { at: [0] },
  'set-acl': { at: [0] }, 'move-item': { at: [0, 1] }, 'rename-item': { at: [0, 1] },
  'copy-item': { at: [1], params: ['destination'] },
  'tee-object': { at: [0], params: ['filepath', 'literalpath'], optional: true },
  'compress-archive': { at: [1], params: ['destinationpath'] },
  'expand-archive': { at: [1], params: ['destinationpath'], here: true },
  'invoke-webrequest': { at: [], params: ['outfile'], optional: true },
  'invoke-restmethod': { at: [], params: ['outfile'], optional: true },
};

const KEYWORDS = new Set(['if', 'elseif', 'else', 'foreach', 'for', 'while', 'do', 'until', 'switch', 'function', 'filter', 'try', 'catch', 'finally', 'trap', 'return', 'throw', 'break', 'continue', 'exit', 'param', 'begin', 'process', 'end', 'class', 'enum', 'using', 'data']);

const pieces = (word) => (word.dynamic ? [word] : word.text.split(',').filter((text) => text !== '').map((text) => ({ ...word, text })));

function cmdletTargets(spec, args) {
  const params = spec.params ?? PATH_PARAMETERS;
  const targets = [];
  const positional = [];
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index];
    const named = word.quoted ? null : /^-([A-Za-z][\w-]*)(?::(.*))?$/.exec(word.text);
    if (!named) {
      positional.push(word);
      continue;
    }
    const name = named[1].toLowerCase();
    if (SWITCHES.has(name)) continue;
    const value = named[2] !== undefined ? { ...word, text: named[2] } : args[++index];
    if (!value) continue;
    const pathLike = params.some((param) => param.startsWith(name));
    if (pathLike || !(VALUES.has(name) || PATH_PARAMETERS.some((param) => param.startsWith(name)))) targets.push(value);
  }
  for (const at of spec.at) if (positional[at]) targets.push(positional[at]);
  return targets.flatMap(pieces);
}

const LITERAL = /^\s*(?:'([^']*)'|"([^"$`]*)")\s*$/;

function callArguments(raw) {
  const inside = raw.slice(raw.indexOf('(') + 1, raw.lastIndexOf(')'));
  const parts = inside.match(/('[^']*'|"[^"]*"|[^,])+/g) ?? [];
  return parts.map((part) => {
    const found = LITERAL.exec(part);
    return found ? literal(found[1] ?? found[2]) : RUN_TIME;
  });
}

/** Refuses a call of an [IO.File] or [IO.Directory] writer, or a new stream writer, unless every path it writes is open. */
function dotnet(word, scope) {
  const call = /\[(?:System\.)?IO\.(File|Directory|StreamWriter|FileStream)\]::(\w+)/i.exec(word.raw);
  if (!call) return;
  const [, type, method] = call;
  const stream = /^(StreamWriter|FileStream)$/i.test(type);
  if (stream ? !/^new$/i.test(method) : /^(Read|Exists|Get|Enumerate|Open(Read|Text)$)/i.test(method)) return;
  const args = word.raw.includes('(') ? callArguments(word.raw.slice(call.index)) : [RUN_TIME];
  const written = /^(Move|Replace)$/i.test(method) ? args : /^Copy$/i.test(method) && !stream ? args.slice(1, 2) : args.slice(0, 1);
  for (const target of written.length > 0 ? written : [RUN_TIME]) scope.write(method, target);
}

const MODULES = new Set(['module', 'script', 'package', 'psresource'].flatMap((noun) => ['install', 'update', 'uninstall', 'save'].map((verb) => `${verb}-${noun}`)));
const WRITER_TYPE = /^(System\.)?IO\.(StreamWriter|FileStream|BinaryWriter)$/i;

/** Refuses a New-Object of a stream writer, unless the path it opens is open. */
function newObject(args, scope, label) {
  const positional = [];
  let [type, list] = [null, null];
  for (let index = 0; index < args.length; index += 1) {
    const named = args[index].quoted ? null : /^-([A-Za-z]+)(?::(.*))?$/.exec(args[index].text);
    if (!named) positional.push(args[index]);
    else if (named[1].toLowerCase() !== 'strict') {
      const name = named[1].toLowerCase();
      const value = named[2] !== undefined ? { ...args[index], text: named[2] } : args[++index];
      if ('typename'.startsWith(name)) type = value;
      else if ('argumentlist'.startsWith(name) || name === 'args') list = value;
    }
  }
  type ??= positional.shift();
  list ??= positional.shift();
  if (!type || !WRITER_TYPE.test(type.text)) return;
  const target = type.raw.includes('(') ? callArguments(type.raw.slice(type.raw.indexOf('(')))[0] : list ? pieces(list)[0] : null;
  scope.write(label, target ?? RUN_TIME);
}

/** Judges one PowerShell command; programs that are not cmdlets go to `native`. */
export function judgePowerShell(words, scope, native) {
  for (const word of words) dotnet(word, scope);
  const [first, second] = words;
  if (second && !second.quoted && /^[-+*/%]?=$/.test(second.text)) {
    if (words.length > 2) judgePowerShell(words.slice(2), scope, native);
    return;
  }
  const called = !first.quoted && first.text === '&';
  const [head, ...args] = called ? words.slice(1) : words;
  if (!head || (!called && (first.text === '.' || head.quoted || head.dynamic || /^[\d[(@$]/.test(head.raw)))) return;
  if (head.dynamic) throw new Unreadable();
  const bare = head.text.split(/[\\/]/).pop();
  const name = bare.toLowerCase();
  if (KEYWORDS.has(name)) return;
  const cmdlet = /\.(exe|cmd|bat|com)$/i.test(bare) ? null : (ALIASES[name] ?? name);
  if (cmdlet === 'invoke-expression') scope.refuse(head.text, 'runs code given inline');
  if (cmdlet === 'start-process') scope.refuse(head.text, 'starts a program the guard cannot read');
  if (MODULES.has(cmdlet)) scope.refuse(head.text, 'changes the installed modules');
  if (cmdlet === 'new-object') return newObject(args, scope, head.text);
  if (cmdlet === null || !Object.hasOwn(CMDLETS, cmdlet)) return native([head, ...args], scope);
  const spec = CMDLETS[cmdlet];
  const targets = cmdletTargets(spec, args);
  const fallback = spec.here ? [literal('*')] : spec.optional ? [] : [RUN_TIME];
  for (const target of targets.length > 0 ? targets : fallback) scope.write(head.text, target);
}

const CMD_WRITERS = {
  del: (operands) => operands, erase: (operands) => operands, rd: (operands) => operands, rmdir: (operands) => operands,
  md: (operands) => operands, mkdir: (operands) => operands, move: (operands) => operands, ren: (operands) => operands, rename: (operands) => operands,
  copy: (operands) => operands.slice(-1), xcopy: (operands) => operands.slice(-1), robocopy: (operands) => operands.slice(1, 2), mklink: (operands) => operands.slice(0, 1),
};

const CONDITIONS = new Set(['exist', 'defined', 'errorlevel', 'cmdextversion']);

function afterCondition(args) {
  let index = 0;
  while (index < args.length && /^(\/i|not)$/i.test(args[index].text)) index += 1;
  if (CONDITIONS.has(args[index]?.text.toLowerCase())) return args.slice(index + 2);
  if (/^(==|equ|neq|lss|leq|gtr|geq)$/i.test(args[index + 1]?.text ?? '')) return args.slice(index + 3);
  return args.slice(index + 1);
}

/** Judges one cmd.exe command; programs that are not builtins go to `native`. */
export function judgeCmd(words, scope, native) {
  const [head, ...args] = words;
  if (head.dynamic) throw new Unreadable();
  const name = head.text.toLowerCase();
  const rest = name === 'if' ? afterCondition(args) : ['do', 'else', 'call'].includes(name) ? args : name === 'start' ? args.filter((word, index) => !/^\//.test(word.text) && !(index === 0 && word.quoted)) : null;
  if (rest) return rest.length > 0 ? judgeCmd(rest, scope, native) : undefined;
  if (name === 'for') return undefined;
  if (name === 'attrib') {
    if (args.some((word) => /^[+-]/.test(word.text))) for (const word of args.filter((arg) => !/^[+\-/]/.test(arg.text))) scope.write(head.text, word);
    return undefined;
  }
  if (!Object.hasOwn(CMD_WRITERS, name)) return native(words, scope);
  const targets = CMD_WRITERS[name](args.filter((word) => !/^\/./.test(word.text)));
  for (const target of targets.length > 0 ? targets : [RUN_TIME]) scope.write(head.text, target);
  return undefined;
}
