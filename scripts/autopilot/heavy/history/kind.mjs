// The kind of a free command: one name for every spelling of one run, made of the program, its leading words and the folders it covers, with no option value in it.

import { existsSync, statSync } from 'node:fs';

export const KIND_PREFIX = 'run: ';

const SUFFIXES = /\.(?:exe|cmd|bat)$/;
export const INTERPRETERS = ['node', 'python', 'python3', 'py', 'deno', 'bun', 'ruby', 'perl', 'bash', 'sh', 'zsh', 'pwsh', 'powershell', 'tsx'];

/** Matches an option written as any leading part of one of `names`, after `-`, `--` or `/`, as PowerShell takes it. */
const shortened = (names) => ({ test: (word) => { const written = /^(?:--?|\/)(\w+):?$/.exec(word)?.[1].toLowerCase(); return written !== undefined && names.some((name) => name.startsWith(written)); } });

const COMMAND_TEXT = [
  { program: /^(?:bash|sh|zsh|dash)$/, option: /^-[a-z]*c[a-z]*$/i },
  { program: /^cmd$/, option: /^(?:\/\w(?::\w+)?)*\/[ckr]/i },
  { program: /^(?:powershell|pwsh)$/, option: shortened(['commandwithargs', 'encodedcommand', 'ec', 'cwa']) },
  { program: /^(?:node|bun|tsx)$/, option: /^(?:-[ep]{1,2}|--eval|--print)(?:=|$)/ },
  { program: /^(?:python[\d.]*|py)$/, option: /^-[bBdEhiIOPqsSuvVx]*c/ },
  { program: /^deno$/, option: /^eval$/ },
  { program: /^ruby$/, option: /^-[acdlnpsSvwWy]*e/ },
  { program: /^perl$/, option: /^-[acdlnpsStTuUvwWX]*[eE]/ },
];
const NAME = /^[\w.@+-]+$/;
const URL = /^[a-z][\w+.-]*:\/\//i;
const ABSOLUTE = /^(?:[A-Za-z]:\/|\/)/;
const EXTENSION = /\.[A-Za-z][\w]*$/;

const slashed = (text) => text.replace(/\\/g, '/');

/** The program as a kind names it: no folder, lower case, no `.exe`, `.cmd` or `.bat`. */
export const programName = (program) => slashed(program).split('/').at(-1).toLowerCase().replace(SUFFIXES, '');

const isOption = (word) => word.length > 1 && word.startsWith('-');

/** The name of an option with nothing glued to it: a long option up to its first `=` or `:`, a short option its letter. */
const optionName = (word) => (word.startsWith('--') ? word.split(/[=:]/)[0] : word.slice(0, 2));

/** True for an option with no `=`, whose next word is its value. */
const takesValue = (word) => isOption(word) && !word.includes('=');

/** True for a word that sets something (`a=b`, `/p:x`, `Header: value`) and so is never a path. */
const isSetting = (word) => /=|^[^:]{2,}:|^[A-Za-z]:.*:/.test(word);

const isPath = (word) => !URL.test(word) && !isSetting(word) && (/[/\\*]/.test(word) || word === '.' || word === '..' || EXTENSION.test(word));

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

const FILE = shortened(['file']);

const VALUED = shortened(['executionpolicy', 'ep', 'windowstyle', 'version', 'psconsolefile', 'inputformat', 'outputformat', 'configurationname']);

/** True when Windows PowerShell runs a file: `-File` comes before any word that is neither an option nor the value of an option that takes one. */
const runsFile = (words) => {
  const at = words.findIndex((word) => FILE.test(word));
  return at >= 0 && words.slice(0, at).every((word, index) => isOption(word) || (index > 0 && VALUED.test(words[index - 1])));
};

/** True for a word of `name` after which it takes its command as text. */
export const isCommandText = (name, word) => COMMAND_TEXT.some(({ program, option }) => program.test(name) && option.test(word));

const hasCommandText = (name, words) => (name === 'powershell' && !runsFile(words)) || words.some((word) => isCommandText(name, word));

/** The words of `words` that stand before the first path or option and look like a name; after a leading option, only an interpreter goes on. */
function leadingWords(words, interpreter) {
  const [first] = words;
  const leading = [];
  let index = 0;
  if (first !== undefined && isOption(first)) {
    leading.push(optionName(first));
    if (!interpreter) return leading;
    index = 1;
  }
  for (; index < words.length && !isOption(words[index]) && !isPath(words[index]) && NAME.test(words[index]); index += 1) leading.push(words[index]);
  return leading;
}

/** The kind of `program` run with `args` in `cwd` of the repository at `root`, `given` being the name `--kind` gave; null when none can be told. */
export function kindOf({ program, args = [], cwd, root = cwd, given }) {
  if (given !== undefined && given !== null && String(given).trim()) return `${KIND_PREFIX}${String(given).trim()}`;
  const name = programName(program);
  const words = args.filter((word) => word !== '--');
  if (hasCommandText(name, words) || String(program).includes('=')) return null;
  const interpreter = INTERPRETERS.includes(name);
  const [first] = words;
  if (interpreter && first !== undefined && !isOption(first) && isPath(first) && !first.includes('*')) {
    return `${KIND_PREFIX}${name} ${fromRoot(absolute(first, cwd), root)}`;
  }
  const isValue = (index) => index > 0 && takesValue(words[index - 1]) && !(index === 1 && interpreter);
  const paths = words.filter((word, index) => !isOption(word) && isPath(word) && !isValue(index));
  const folders = paths.length > 0 ? paths.map((word) => folderOf(word, cwd, root)) : [under(fromRoot(absolute(cwd, cwd), root), '**')];
  return `${KIND_PREFIX}${[name, ...leadingWords(words, interpreter), ...[...new Set(folders)].sort()].join(' ')}`;
}
