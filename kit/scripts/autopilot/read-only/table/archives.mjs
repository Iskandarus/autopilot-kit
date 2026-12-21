// The programs that pack and unpack: what each writes, the archive it builds or the folder it unpacks into, unless it only lists or prints.

import { splitArgs } from '../options.mjs';
import { RUN_TIME, literal } from '../scope.mjs';

const STDOUT = '-';
const HERE = literal('*');

const TAR_LONG = ['file', 'directory', 'blocking-factor', 'files-from', 'exclude-from', 'starting-file', 'newer', 'group', 'owner', 'mode', 'tape-length', 'label', 'format', 'use-compress-program', 'transform', 'exclude', 'mtime'];

function tar(args, scope, label) {
  const [first, ...rest] = args;
  const words = first && !first.dynamic && /^[A-Za-z]+$/.test(first.text) ? [{ ...first, text: `-${first.text}` }, ...rest] : args;
  const parsed = splitArgs(words, { short: 'fCbTXKNgLVHI', long: TAR_LONG });
  if (parsed.has('to-command')) scope.refuse(`${label} --to-command`, 'runs a command on every file');
  if (parsed.has('x', 'extract', 'get') && !parsed.has('O', 'to-stdout')) {
    const folder = parsed.values('C', 'directory')[0];
    scope.write(label, folder ? scope.inside(folder) : HERE);
  }
  const archive = parsed.values('f', 'file')[0];
  if (parsed.has('c', 'create', 'r', 'append', 'u', 'update', 'A', 'catenate', 'concatenate', 'delete') && archive && archive.text !== STDOUT) scope.write(label, archive);
}

function zip(args, scope, label) {
  const parsed = splitArgs(args, { short: 'bnPtO', long: ['temp-path', 'suffixes', 'password', 'output-file', 'out'] });
  const [archive, ...files] = parsed.operands;
  const outputs = parsed.values('O', 'output-file', 'out');
  for (const word of outputs.length > 0 ? outputs : archive && archive.text !== STDOUT ? [archive] : []) scope.write(label, word);
  if (parsed.has('m', 'move')) for (const word of files) scope.write(label, word);
}

function unzip(args, scope, label) {
  const parsed = splitArgs(args, { short: 'dPx' });
  if (parsed.has('l', 't', 'v', 'p', 'c', 'Z', 'z')) return;
  const folder = parsed.values('d')[0];
  scope.write(label, folder ? scope.inside(folder) : HERE);
}

function compressor(args, scope, label) {
  const parsed = splitArgs(args, { short: 'oS', long: ['output', 'suffix'] });
  if (parsed.has('c', 'stdout', 'to-stdout', 'l', 'list', 't', 'test')) return;
  for (const word of [...parsed.operands.filter((operand) => operand.text !== STDOUT), ...parsed.values('o', 'output')]) scope.write(label, word);
}

function sevenZip(args, scope, label) {
  const [command, archive] = args.filter((word) => !word.text.startsWith('-'));
  const verb = command?.text.toLowerCase();
  if (['a', 'u', 'd', 'rn'].includes(verb)) scope.write(label, archive ?? RUN_TIME);
  if (['x', 'e'].includes(verb)) {
    const folder = args.find((word) => word.text.startsWith('-o'));
    scope.write(label, folder ? scope.inside({ ...folder, text: folder.text.slice(2) }) : HERE);
  }
}

function jar(args, scope, label) {
  const [mode, ...rest] = args;
  const letters = mode?.text.replace(/^-/, '') ?? '';
  if (letters.includes('x')) scope.write(label, HERE);
  if (/[cu]/.test(letters) && letters.includes('f')) scope.write(label, rest[0] ?? RUN_TIME);
}

function cpio(args, scope, label) {
  const parsed = splitArgs(args, { short: 'OFIEHRMC', long: ['file', 'format', 'pattern-file', 'owner', 'message', 'io-size'] });
  for (const word of parsed.values('O', 'F', 'file')) scope.write(label, word);
  if (parsed.has('i', 'extract') && !parsed.has('t', 'list')) scope.write(label, HERE);
  if (parsed.has('p', 'pass-through')) scope.write(label, parsed.operands[0] ? scope.inside(parsed.operands[0]) : RUN_TIME);
}

function ar(args, scope, label) {
  const [mode, archive] = args.filter((word) => !/^--/.test(word.text));
  const letters = mode?.text.replace(/^-/, '') ?? '';
  if (letters.includes('x')) scope.write(label, HERE);
  if (/[dmqr]/.test(letters)) scope.write(label, archive ?? RUN_TIME);
}

const COMPRESSORS = ['gzip', 'gunzip', 'bzip2', 'bunzip2', 'xz', 'unxz', 'lzma', 'unlzma', 'zstd', 'unzstd', 'compress', 'uncompress', 'lz4', 'brotli', 'pigz'];

export const ARCHIVES = {
  tar,
  bsdtar: tar,
  zip,
  unzip,
  ...Object.fromEntries(COMPRESSORS.map((name) => [name, compressor])),
  '7z': sevenZip,
  '7za': sevenZip,
  '7zr': sevenZip,
  '7zz': sevenZip,
  jar,
  cpio,
  ar,
};
