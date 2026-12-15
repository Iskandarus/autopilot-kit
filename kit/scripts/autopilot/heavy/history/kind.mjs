// The kind of a free command: one name for every spelling of one run, made of the program, its leading words and the folders it covers, with no option value in it.

import { existsSync, statSync } from 'node:fs';

export const KIND_PREFIX = 'run: ';

const SUFFIXES = /\.(?:exe|cmd|bat)$/;
const INTERPRETERS = ['node', 'python', 'python3', 'py', 'deno', 'bun', 'ruby', 'perl', 'bash', 'sh', 'zsh', 'pwsh', 'powershell', 'tsx'];
const SHELL_TEXT = {
  bash: /^-[a-z]*c[a-z]*$/,
  sh: /^-[a-z]*c[a-z]*$/,
  zsh: /^-[a-z]*c[a-z]*$/,
  dash: /^-[a-z]*c[a-z]*$/,
  cmd: /^\/[ck]$/,
  powershell: /^-(?:c|command|ec|encodedcommand|commandwithargs|cwa)$/,
  pwsh: /^-(?:c|command|ec|encodedcommand|commandwithargs|cwa)$/,
};
const URL = /^[a-z][\w+.-]*:\/\//i;
const ABSOLUTE = /^(?:[A-Za-z]:\/|\/)/;
const EXTENSION = /\.[A-Za-z][\w]*$/;

const slashed = (text) => text.replace(/\\/g, '/');

/** The program as a kind names it: no folder, lower case, no `.exe`, `.cmd` or `.bat`. */
export const programName = (program) => slashed(program).split('/').at(-1).toLowerCase().replace(SUFFIXES, '');

const isOption = (word) => word.length > 1 && word.startsWith('-');

const isPath = (word) => !URL.test(word) && (/[/\\*]/.test(word) || word === '.' || word === '..' || EXTENSION.test(word));

/** `path` as a plain absolute path with `/`, `.` and `..` worked out. */
function absolute(path, cwd) {
  const joined = ABSOLUTE.test(slashed(path)) ? slashed(path) : `${slashed(cwd).replace(/\/+$/, '')}/${slashed(path)}`;
  const [head, ...rest] = joined.split('/');
  const parts = [];
  for (const part of rest) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return [head, ...parts].join('/');
}

/** `path` relative to `root`, with `/`, or as it stands when it is outside it. */
function fromRoot(path, root) {
  const base = absolute(root, root);
  if (path.toLowerCase() === base.toLowerCase()) return '';
  return path.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? path.slice(base.length + 1) : path;
}

const under = (folder, tail) => (folder ? `${folder}/${tail}` : tail);

function isFolder(word, path) {
  if (/[/\\]$/.test(word) || word === '.' || word === '..') return true;
  if (EXTENSION.test(word)) return false;
  try {
    return !existsSync(path) || statSync(path).isDirectory();
  } catch {
    return true;
  }
}

/** The folder rule of one path word: `<folder>/*` for a file or a one-level glob, `<folder>/**` for a folder or a deeper glob. */
function folderOf(word, cwd, root) {
  const path = absolute(word, cwd);
  if (word.includes('*')) {
    const parts = fromRoot(path, root).split('/');
    const first = parts.findIndex((part) => part.includes('*'));
    const deep = word.includes('**') || first < parts.length - 1;
    return under(parts.slice(0, first).join('/'), deep ? '**' : '*');
  }
  const relative = fromRoot(path, root);
  if (isFolder(word, path)) return under(relative, '**');
  return under(relative.split('/').slice(0, -1).join('/'), '*');
}

/** The kind of `program` run with `args` in `cwd` of the repository at `root`, `given` being the name `--kind` gave; null when none can be told. */
export function kindOf({ program, args = [], cwd, root = cwd, given }) {
  if (given !== undefined && given !== null && String(given).trim()) return `${KIND_PREFIX}${String(given).trim()}`;
  const name = programName(program);
  const words = args.filter((word) => word !== '--');
  if (SHELL_TEXT[name] && words.some((word) => SHELL_TEXT[name].test(word.toLowerCase()))) return null;
  const [first] = words;
  if (INTERPRETERS.includes(name) && first !== undefined && !isOption(first) && isPath(first) && !first.includes('*')) {
    return `${KIND_PREFIX}${name} ${fromRoot(absolute(first, cwd), root)}`;
  }
  const leading = [];
  let index = 0;
  if (first !== undefined && isOption(first)) {
    leading.push(first.split('=')[0]);
    index = 1;
  }
  for (; index < words.length && !isOption(words[index]) && !isPath(words[index]); index += 1) {
    if (!URL.test(words[index])) leading.push(words[index]);
  }
  const paths = words.filter((word) => !isOption(word) && isPath(word));
  const folders = paths.length > 0 ? paths.map((word) => folderOf(word, cwd, root)) : [under(fromRoot(absolute(cwd, cwd), root), '**')];
  return `${KIND_PREFIX}${[name, ...leading, ...[...new Set(folders)].sort()].join(' ')}`;
}
