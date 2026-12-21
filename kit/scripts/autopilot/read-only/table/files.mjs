// The programs that write the files they name: file commands, in-place editors and editors, sort -o, find's writing actions and downloaders.

import { splitArgs } from '../options.mjs';
import { Unreadable } from '../reasons.mjs';
import { RUN_TIME, literal } from '../scope.mjs';

const STDOUT = '-';

function writeEach(label, words, scope) {
  for (const word of words.length > 0 ? words : [RUN_TIME]) scope.write(label, word);
}

/** A command that writes the operands `pick` chooses, with `spec` naming its options that take a value. */
const writer = (spec, pick = ({ operands }) => operands) => (args, scope, label) => writeEach(label, pick(splitArgs(args, spec), scope), scope);

const afterMode = ({ operands, values }) => (values('reference').length > 0 ? operands : operands.slice(1));

const toFolderOrLast = ({ operands, values }) => {
  const folders = values('t', 'target-directory');
  return folders.length > 0 ? folders : operands.slice(-1);
};

function tee(args, scope, label) {
  for (const word of splitArgs(args, { long: ['output-error'] }).operands) scope.write(label, word);
}

function ln(args, scope, label) {
  const parsed = splitArgs(args, { short: 'tS', long: ['target-directory', 'suffix'] });
  const { operands } = parsed;
  if (operands.length === 1 && parsed.values('t', 'target-directory').length === 0) {
    const [only] = operands;
    writeEach(label, [only.dynamic ? only : literal(only.text.split(/[\\/]/).pop())], scope);
  } else writeEach(label, toFolderOrLast(parsed), scope);
}

function install(args, scope, label) {
  const parsed = splitArgs(args, { short: 'mogSt', long: ['mode', 'owner', 'group', 'suffix', 'target-directory', 'strip-program'] });
  writeEach(label, parsed.has('d', 'directory') ? parsed.operands : toFolderOrLast(parsed), scope);
}

function dd(args, scope, label) {
  for (const word of args) if (word.text.startsWith('of=')) scope.write(label, { ...word, text: word.text.slice(3), raw: word.raw });
}

function patch(args, scope, label) {
  if (!splitArgs(args, { short: 'pioDdBrzFVYg' }).has('dry-run')) scope.write(label, RUN_TIME);
}

function split(args, scope, label) {
  const parsed = splitArgs(args, { short: 'abClnt', long: ['suffix-length', 'additional-suffix', 'bytes', 'line-bytes', 'lines', 'number', 'separator'] });
  if (parsed.has('filter')) scope.refuse(`${label} --filter`, 'runs a command on every part');
  const prefix = parsed.operands[1];
  scope.write(label, prefix ? (prefix.dynamic ? prefix : literal(`${prefix.text}*`)) : literal('x*'));
}

function csplit(args, scope, label) {
  const prefix = splitArgs(args, { short: 'bfn', long: ['suffix-format', 'prefix', 'digits'] }).values('f', 'prefix')[0];
  scope.write(label, prefix ? (prefix.dynamic ? prefix : literal(`${prefix.text}*`)) : literal('xx*'));
}

function awk(args, scope, label) {
  const parsed = splitArgs(args, { short: 'fvFEil', long: ['file', 'assign', 'field-separator', 'exec', 'include', 'load'] });
  if (!parsed.values('i', 'include').some((word) => /^inplace(\.awk)?$/.test(word.text))) return;
  const files = parsed.has('f', 'file', 'E', 'exec') ? parsed.operands : parsed.operands.slice(1);
  writeEach(label, files.filter((word) => !/^[A-Za-z_]\w*=/.test(word.text)), scope);
}

const EDITOR_READS = ['--version', '--help', '-h'];

function editor(args, scope, label) {
  if (args.length === 0 || !args.every((word) => EDITOR_READS.includes(word.text))) scope.refuse(label, 'edits files');
}

function sed(args, scope, label) {
  if (!args.some((word) => /^--in-place/.test(word.text) || /^-[nrEsuz]*i/.test(word.text))) return;
  const parsed = splitArgs(args, { short: 'efl', long: ['expression', 'file', 'line-length'] });
  const scripted = parsed.has('e', 'f', 'expression', 'file');
  writeEach(label, scripted ? parsed.operands : parsed.operands.slice(1), scope);
}

function sort(args, scope, label) {
  const spec = { short: 'oTSkt', long: ['output', 'temporary-directory', 'buffer-size', 'key', 'field-separator', 'files0-from', 'compress-program', 'parallel', 'batch-size', 'random-source'] };
  for (const word of splitArgs(args, spec).values('o', 'output')) scope.write(label, word);
}

function uniq(args, scope, label) {
  const output = splitArgs(args, { short: 'fsw', long: ['skip-fields', 'skip-chars', 'check-chars', 'group', 'all-repeated'] }).operands[1];
  if (output && output.text !== STDOUT) scope.write(label, output);
}

const FIND_WRITES = new Set(['-fprint', '-fprint0', '-fls']);
const FIND_RUNS = new Set(['-exec', '-execdir', '-ok', '-okdir']);

function find(args, scope, label) {
  let index = 0;
  while (index < args.length && /^-([HLP]|O\d*)$/.test(args[index].text)) index += 1;
  const roots = [];
  while (index < args.length && !/^[-(!),]/.test(args[index].text)) roots.push(args[index++]);
  const bases = roots.length > 0 ? roots : [literal('.')];
  for (; index < args.length; index += 1) {
    const { text } = args[index];
    if (text === '-delete') for (const root of bases) scope.write(`${label} -delete`, scope.inside(root));
    else if (FIND_WRITES.has(text) || text === '-fprintf') scope.write(`${label} ${text}`, args[++index] ?? RUN_TIME);
    else if (FIND_RUNS.has(text)) {
      const end = args.findIndex((word, at) => at > index && (word.text === ';' || word.text === '+'));
      if (end < 0) throw new Unreadable();
      const command = args.slice(index + 1, end);
      for (const root of bases) {
        const found = command.map((word) => (word.text === '{}' ? scope.inside(root) : word.text.includes('{}') ? RUN_TIME : word));
        if (found.length > 0) scope.judge(found, scope.with({ fed: false, cwd: text.endsWith('dir') ? scope.folder(root) : scope.cwd }));
      }
      index = end;
    }
  }
}

const CURL_VALUED = 'oDcKeEdFHuUxXTwAbrmyYCzQtP';
const CURL_LONG = ['output', 'dump-header', 'cookie-jar', 'config', 'output-dir', 'trace', 'trace-ascii', 'stderr', 'libcurl', 'etag-save', 'hsts', 'alt-svc', 'data', 'header', 'user', 'request', 'url', 'form', 'write-out', 'user-agent', 'cookie', 'referer', 'max-time', 'connect-timeout', 'retry', 'proxy'];

function curl(args, scope, label) {
  const parsed = splitArgs(args, { short: CURL_VALUED, long: CURL_LONG });
  const folder = parsed.values('output-dir')[0];
  const base = folder ? scope.folder(folder) : scope.cwd;
  const named = parsed.values('o', 'output', 'D', 'dump-header', 'c', 'cookie-jar', 'trace', 'trace-ascii', 'stderr', 'libcurl', 'etag-save', 'hsts', 'alt-svc');
  for (const word of named) if (word.text !== STDOUT) scope.write(label, word, base);
  if (parsed.has('O', 'remote-name', 'remote-name-all', 'J', 'remote-header-name')) scope.write(label, literal('*'), base);
}

function wget(args, scope, label) {
  const long = ['output-document', 'output-file', 'append-output', 'directory-prefix', 'execute', 'input-file', 'base', 'timeout', 'tries', 'wait', 'user-agent', 'level', 'accept', 'reject', 'domains'];
  const parsed = splitArgs(args, { short: 'OoaPeiBTtwUlAR', long });
  for (const word of parsed.values('o', 'output-file', 'a', 'append-output')) scope.write(label, word);
  const documents = parsed.values('O', 'output-document').filter((word) => word.text !== STDOUT);
  if (parsed.values('O', 'output-document').length > 0) for (const word of documents) scope.write(label, word);
  else {
    const folder = parsed.values('P', 'directory-prefix')[0];
    scope.write(label, folder ? scope.inside(folder) : literal('*'));
  }
}

export const FILES = {
  tee,
  touch: writer({ short: 'dtr', long: ['date', 'reference', 'time'] }),
  mkdir: writer({ short: 'm', long: ['mode', 'context'] }),
  rmdir: writer({}),
  rm: writer({}),
  unlink: writer({}),
  shred: writer({ short: 'ns', long: ['iterations', 'size', 'random-source'] }),
  truncate: writer({ short: 'sr', long: ['size', 'reference'] }),
  chmod: writer({ long: ['reference'] }, afterMode),
  chown: writer({ long: ['reference', 'from'] }, afterMode),
  chgrp: writer({ long: ['reference'] }, afterMode),
  mv: writer({ short: 'tS', long: ['target-directory', 'suffix'] }, ({ operands, values }) => [...operands, ...values('t', 'target-directory')]),
  cp: writer({ short: 'tS', long: ['target-directory', 'suffix'] }, toFolderOrLast),
  ln,
  install,
  dd,
  patch,
  split,
  csplit,
  rsync: writer({ short: 'efTB', long: ['rsh', 'filter', 'exclude', 'include', 'temp-dir', 'partial-dir', 'backup-dir', 'suffix'] }, ({ operands, has }) => (has('remove-source-files') ? operands : operands.slice(-1))),
  sponge: writer({}),
  rename: writer({}, ({ operands }) => operands.slice(1)),
  sed,
  awk,
  gawk: awk,
  ...Object.fromEntries(['vi', 'vim', 'nvim', 'view', 'gvim', 'ex', 'ed', 'red', 'emacs'].map((name) => [name, editor])),
  sort,
  uniq,
  find,
  curl,
  wget,
};
