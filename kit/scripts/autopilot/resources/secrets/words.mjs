// What a run or a place of the queue keeps of the words it was given: the values of the variables its project names in `secretVariables` hidden, the rest letter for letter.

import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { HIDDEN, secretHider } from '../../checks/remote/masker.mjs';
import { CONFIG_FILE } from '../../config/fields.mjs';
import { KIND_PREFIX } from '../../heavy/history/kind.mjs';
import { git } from '../../shell.mjs';

/** What a kind is told with in place of a value that leaves only a part of itself there: a plain word, no path. */
const STAND_IN = 'hidden-by-the-autopilot-kit';

const slashed = (value) => value.replace(/[\\/]+/g, '/');

function hiderOf(values) {
  const hider = secretHider();
  for (const value of values) hider.hide(value);
  return hider.clean;
}

/** `options` with their `why`, where given, as `text` keeps it, and with the `what` that `whatOf` answers for the one given and the one `made` for the run, where there is one. */
const keptOptions = (text, whatOf) => (options, made) => {
  const kept = { what: whatOf(options.what, made), why: options.why === undefined ? undefined : text(options.why) };
  return { ...options, ...Object.fromEntries(Object.entries(kept).filter(([, value]) => value !== undefined)) };
};

/** The folder and file names in those of `values` that hold a slash, which a kind can keep without the rest of the value. */
const piecesOf = (values) => values.filter((value) => /[\\/]/.test(value)).flatMap((value) => value.trim().split(/[\\/]+/)).filter((piece) => !['', '.', '..'].includes(piece));

/** Keeps a kind with `values` hidden, `path` hiding them as a kind writes them: told by `tell` from the words as they are, and from words with a stand-in for the value when a part of one is left. */
function kindHider(values, text, path) {
  const pieces = piecesOf(values);
  const hide = (kind) => (kind === null ? null : `${KIND_PREFIX}${path(kind.slice(KIND_PREFIX.length).replaceAll(STAND_IN, HIDDEN))}`);
  const leavesPart = (kind) => kind !== null && pieces.some((piece) => kind.slice(KIND_PREFIX.length).replaceAll(HIDDEN, '\n').includes(piece));
  return (tell) => {
    const kind = hide(tell((word) => word));
    return leavesPart(kind) ? hide(tell((word) => text(word).replaceAll(HIDDEN, STAND_IN))) : kind;
  };
}

/** Keeps every text with `values` hidden; a kind and a path also with a value whose `\` or doubled `/` they write as `/`. */
function hiding(values) {
  const text = hiderOf(values);
  const path = hiderOf(values.flatMap((value) => [value, slashed(value)]));
  const whatOf = (typed, made) => (typed === undefined ? made : text(typed));
  return { known: true, text, path, options: keptOptions(text, whatOf), command: (words) => text(words.join(' ')), kind: kindHider(values, text, path) };
}

/** Keeps texts whose secrets cannot be known: the program of a command, also in place of a given `what`, and no kind. */
const UNKNOWN = {
  known: false,
  text: () => HIDDEN,
  path: () => HIDDEN,
  options: keptOptions(() => HIDDEN, (typed, made) => made ?? (typed === undefined ? undefined : HIDDEN)),
  command: ([program]) => `${program} ${HIDDEN}`,
  kind: () => null,
};

/** Keeps every text as it was given. */
export const AS_GIVEN = hiding([]);

const upward = (folder) => (dirname(folder) === folder ? [folder] : [folder, ...upward(dirname(folder))]);

const asked = (folder, ...questions) => git(['rev-parse', '--path-format=absolute', ...questions], folder).split(/\r?\n/);

/** The folders that can hold the configuration for `folder`, there or not yet: the main folder of its repository, or else its worktree, the repository it is a submodule of and all above its git folder; none outside a repository, and null when git cannot tell. */
function configFoldersOf(folder) {
  const folders = upward(resolve(folder)).filter((path) => existsSync(path));
  if (folders.length === 0) return [];
  let common;
  try {
    [common] = asked(folders[0], '--git-common-dir');
  } catch {
    return folders.some((path) => existsSync(join(path, '.git'))) ? null : [];
  }
  const main = dirname(common);
  const usual = basename(common) === '.git';
  if (usual && existsSync(join(main, CONFIG_FILE))) return [main];
  try {
    return [...asked(folders[0], '--show-toplevel', '--show-superproject-working-tree'), ...(usual ? [] : upward(main))];
  } catch {
    return null;
  }
}

/** The names in `secretVariables` of the configuration in `folder`, whatever its other fields hold; none without the file, and null when they cannot be read. */
function secretNames(folder) {
  const file = join(folder, CONFIG_FILE);
  if (!existsSync(file)) return [];
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const names = raw.secretVariables ?? [];
    return Array.isArray(names) && names.every((name) => typeof name === 'string') ? names : null;
  } catch {
    return null;
  }
}

/** How the words of a run in `folder` are kept, by every configuration found for its repository and the values in `env`. */
export function keptWords(folder, env = process.env) {
  const names = configFoldersOf(folder)?.map(secretNames) ?? [null];
  return names.includes(null) ? UNKNOWN : hiding(names.flat().map((name) => env[name] ?? ''));
}
