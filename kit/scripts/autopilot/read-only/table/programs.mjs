// The programs that run other code: wrappers whose command is judged in their place, shells and eval read again, and interpreters given code inline or on stdin.

import { splitArgs } from '../options.mjs';
import { Unreadable } from '../reasons.mjs';
import { RUN_TIME, literal } from '../scope.mjs';

const INLINE = 'runs code given inline';
const FED = 'reads its program from a pipe or a heredoc';

/** A program that runs the command after its options and `skip` operands, with `spec` naming its options that take a value. */
const wrapper = (spec = {}, skip = 0) => (args, scope) => {
  const { operands } = splitArgs(args, { ...spec, leading: true });
  const command = operands.slice(skip);
  if (command.length > 0) scope.judge(command, scope);
};

function commandBuiltin(args, scope) {
  const parsed = splitArgs(args, { leading: true });
  if (!parsed.has('v', 'V') && parsed.operands.length > 0) scope.judge(parsed.operands, scope);
}

function time(args, scope, label) {
  const parsed = splitArgs(args, { short: 'of', long: ['output', 'format'], leading: true });
  for (const word of parsed.values('o', 'output')) scope.write(label, word);
  if (parsed.operands.length > 0) scope.judge(parsed.operands, scope);
}

function env(args, scope) {
  const parsed = splitArgs(args, { short: 'uCS', long: ['unset', 'chdir', 'split-string'], leading: true });
  const first = parsed.operands.findIndex((word) => !/^[A-Za-z_]\w*=/.test(word.text));
  const command = first < 0 ? [] : parsed.operands.slice(first);
  const folder = parsed.values('C', 'chdir')[0];
  const inner = folder ? scope.with({ cwd: scope.folder(folder) }) : scope;
  const split = parsed.values('S', 'split-string')[0];
  if (split) {
    if (split.dynamic || command.some((word) => word.dynamic)) throw new Unreadable();
    inner.read([split.text, ...command.map((word) => word.raw)].join(' '), inner.with({ dialect: 'bash' }));
  } else if (command.length > 0) inner.judge(command, inner);
}

function xargs(args, scope) {
  const long = ['arg-file', 'delimiter', 'eof', 'replace', 'max-lines', 'max-args', 'max-procs', 'max-chars', 'process-slot-var'];
  const parsed = splitArgs(args, { short: 'adEeILlnPs', long, leading: true });
  const replaced = parsed.values('I', 'replace')[0]?.text ?? (parsed.has('i') ? '{}' : null);
  const command = parsed.operands.length > 0 ? parsed.operands : [literal('echo')];
  const words = replaced ? command.map((word, index) => (index > 0 && word.text.includes(replaced) ? RUN_TIME : word)) : [...command, RUN_TIME];
  scope.judge(words, scope.with({ fed: false }));
}

/** Judges the program `operand` names as a command, past the version of an npm package name. */
function runPackage(operands, scope) {
  const [name, ...rest] = operands;
  if (!name) return;
  const bare = name.text.replace(/^(@[^/]+\/)?([^@]+)(@.*)?$/, '$2');
  scope.judge([{ ...name, text: bare }, ...rest], scope);
}

function npx(args, scope) {
  const parsed = splitArgs(args, { short: 'pc', long: ['package', 'call'], leading: true });
  const code = parsed.values('c', 'call')[0];
  if (code) {
    if (code.dynamic) throw new Unreadable();
    scope.read(code.text, scope.with({ dialect: 'bash' }));
  }
  runPackage(parsed.operands, scope);
}

function shell(args, scope, label) {
  const parsed = splitArgs(args, { short: 'oO', long: ['rcfile', 'init-file'], leading: true });
  if (parsed.has('c')) {
    const [code] = parsed.operands;
    if (!code || code.dynamic) throw new Unreadable();
    scope.read(code.text, scope.with({ dialect: 'bash', fed: false }));
  } else if ((parsed.operands.length === 0 || parsed.has('s')) && scope.fed) scope.refuse(label, FED);
}

function evaluate(args, scope) {
  if (args.some((word) => word.dynamic)) throw new Unreadable();
  scope.read(args.map((word) => word.text).join(' '), scope.with({ dialect: 'bash', fed: false }));
}

/** An interpreter: `inline` names its options that take code, `spec` its options that take a value. */
const interpreter = (inline, spec = {}, more = () => {}) => (args, scope, label) => {
  const parsed = splitArgs(args, { ...spec, leading: true });
  const given = parsed.options.find((option) => inline.includes(option.name));
  if (given) scope.refuse(`${label} ${given.name.length === 1 ? '-' : '--'}${given.name}`, INLINE);
  if (more(parsed, scope, label)) return;
  const [script] = parsed.operands;
  if ((!script || script.text === '-') && scope.fed) scope.refuse(label, FED);
};

const NODE_LONG = ['require', 'import', 'loader', 'experimental-loader', 'conditions', 'input-type', 'title', 'env-file', 'test-reporter', 'test-reporter-destination', 'test-name-pattern', 'test-skip-pattern', 'redirect-warnings', 'cpu-prof-dir', 'heap-prof-dir', 'diagnostic-dir'];

function nodeWrites(parsed, scope, label) {
  for (const word of parsed.values('test-reporter-destination', 'redirect-warnings')) if (!['stdout', 'stderr'].includes(word.text)) scope.write(label, word);
  if (parsed.has('cpu-prof', 'heap-prof')) {
    const folder = parsed.values('cpu-prof-dir', 'heap-prof-dir', 'diagnostic-dir')[0];
    scope.write(label, folder ? scope.inside(folder) : literal('*'));
  }
}

function pythonModule(parsed, scope) {
  const module = parsed.values('m')[0];
  if (module) scope.judge([module, ...parsed.operands], scope);
  return Boolean(module);
}

const inPlace = (parsed, scope, label) => {
  if (!parsed.has('i')) return false;
  for (const word of parsed.operands.length > 0 ? parsed.operands : [RUN_TIME]) scope.write(label, word);
  return true;
};

function powershell(args, scope, label) {
  let index = 0;
  for (; index < args.length && /^[-/]/.test(args[index].text); index += 1) {
    const name = args[index].text.replace(/^[-/]+/, '').toLowerCase();
    if (name === '') break;
    if (name === 'e' || name === 'ec' || (name.length > 1 && 'encodedcommand'.startsWith(name))) scope.refuse(`${label} -EncodedCommand`, 'hides its command');
    if (name === 'c' || (name.length > 2 && 'command'.startsWith(name))) {
      index += 1;
      break;
    }
    if (name === 'f' || 'file'.startsWith(name)) return;
    if (['ep', 'executionpolicy', 'windowstyle', 'w', 'configurationname', 'wd', 'workingdirectory', 'outputformat', 'of', 'inputformat', 'if', 'version', 'v', 'settingsfile'].includes(name)) index += 1;
  }
  const rest = args.slice(index);
  if (rest.length === 0 || (rest.length === 1 && rest[0].text === '-')) {
    if (scope.fed) scope.refuse(label, FED);
    return;
  }
  if (label.toLowerCase() === 'pwsh' && !/^[-/]c/i.test(args[index - 1]?.text ?? '')) return;
  if (rest.some((word) => word.dynamic)) throw new Unreadable();
  scope.read(rest.map((word) => word.text).join(' '), scope.with({ dialect: 'powershell', fed: false }));
}

function cmd(args, scope, label) {
  const at = args.findIndex((word) => /^\/[ck]/i.test(word.text));
  if (at < 0) {
    if (scope.fed) scope.refuse(label, FED);
    return;
  }
  const rest = [{ ...args[at], text: args[at].text.slice(2) }, ...args.slice(at + 1)].filter((word) => word.text !== '');
  if (rest.some((word) => word.dynamic)) throw new Unreadable();
  scope.read(rest.map((word) => word.text).join(' '), scope.with({ dialect: 'cmd', fed: false }));
}

const SHELLS = ['bash', 'sh', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'fish'];
const PYTHONS = ['python', 'python2', 'python3', 'py', 'pypy', 'pypy3'];

export const PROGRAMS = {
  timeout: wrapper({ short: 'sk', long: ['signal', 'kill-after'] }, 1),
  nohup: wrapper(),
  chronic: wrapper(),
  unbuffer: wrapper(),
  winpty: wrapper(),
  busybox: wrapper(),
  nice: wrapper({ short: 'n', long: ['adjustment'] }),
  ionice: wrapper({ short: 'cnp', long: ['class', 'classdata', 'pid'] }),
  stdbuf: wrapper({ short: 'ioe', long: ['input', 'output', 'error'] }),
  caffeinate: wrapper({ short: 'tw' }),
  sudo: wrapper({ short: 'ugpCDhrtTUR', long: ['user', 'group', 'prompt', 'close-from', 'chdir', 'host', 'role', 'type', 'command-timeout', 'other-user'] }),
  doas: wrapper({ short: 'uC' }),
  exec: wrapper({ short: 'a' }),
  builtin: wrapper(),
  command: commandBuiltin,
  time,
  env,
  xargs,
  npx,
  bunx: npx,
  pnpx: npx,
  uvx: (args, scope) => runPackage(splitArgs(args, { long: ['from', 'with', 'python'], leading: true }).operands, scope),
  eval: evaluate,
  ...Object.fromEntries(SHELLS.map((name) => [name, shell])),
  node: interpreter(['e', 'eval', 'p', 'print'], { short: 'rC', long: NODE_LONG }, nodeWrites),
  nodejs: interpreter(['e', 'eval', 'p', 'print'], { short: 'rC', long: NODE_LONG }, nodeWrites),
  ...Object.fromEntries(PYTHONS.map((name) => [name, interpreter(['c'], { short: 'mWXQ' }, pythonModule)])),
  perl: interpreter(['e', 'E'], { short: 'IMmx' }, inPlace),
  ruby: interpreter(['e'], { short: 'rIC' }, inPlace),
  php: interpreter(['r'], { short: 'cdfz' }),
  powershell,
  pwsh: powershell,
  cmd,
};
