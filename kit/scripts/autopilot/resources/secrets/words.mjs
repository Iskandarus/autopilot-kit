// What a run or a place of the queue keeps of the words it was given: the values of the variables its project names in `secretVariables` hidden, the rest letter for letter.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { HIDDEN, secretHider } from '../../checks/remote/masker.mjs';
import { CONFIG_FILE } from '../../config/fields.mjs';
import { git } from '../../shell.mjs';

const slashed = (value) => value.replace(/[\\/]+/g, '/');

function hiderOf(values) {
  const hider = secretHider();
  for (const value of values) hider.hide(value);
  return hider.clean;
}

/** `options` with their `what` and `why`, where given, as `text` keeps them. */
const keptOptions = (text) => (options) => ({ ...options, ...Object.fromEntries(['what', 'why'].filter((name) => options[name] !== undefined).map((name) => [name, text(options[name])])) });

/** Keeps every text with `values` hidden; a kind and a path also with a value whose `\` or doubled `/` they write as `/`. */
function hiding(values) {
  const text = hiderOf(values);
  const path = hiderOf(values.flatMap((value) => [value, slashed(value)]));
  return { known: true, text, path, options: keptOptions(text), command: (words) => text(words.join(' ')), kind: (kind) => (kind === null ? null : path(kind)) };
}

/** Keeps texts whose secrets cannot be known: the program of a command, and no kind. */
const UNKNOWN = { known: false, text: () => HIDDEN, path: () => HIDDEN, options: keptOptions(() => HIDDEN), command: ([program]) => `${program} ${HIDDEN}`, kind: () => null };

/** Keeps every text as it was given. */
export const AS_GIVEN = hiding([]);

const upward = (folder) => (dirname(folder) === folder ? [folder] : [folder, ...upward(dirname(folder))]);

/** The main folder of the repository `folder` is in, or would be in once made; null outside one, and undefined for one git cannot read. */
function mainFolderOf(folder) {
  const folders = upward(resolve(folder)).filter((path) => existsSync(path));
  try {
    return dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folders[0]));
  } catch {
    return folders.some((path) => existsSync(join(path, '.git'))) ? undefined : null;
  }
}

/** The names in `secretVariables` of the configuration in `main`, whatever its other fields hold; none without the file, and null when they cannot be read. */
function secretNames(main) {
  const file = join(main, CONFIG_FILE);
  if (!existsSync(file)) return [];
  try {
    const names = JSON.parse(readFileSync(file, 'utf8'))?.secretVariables ?? [];
    return Array.isArray(names) && names.every((name) => typeof name === 'string') ? names : null;
  } catch {
    return null;
  }
}

/** How the words of a run in `folder` are kept, by the configuration in the main folder of its repository and the values in `env`. */
export function keptWords(folder, env = process.env) {
  const main = mainFolderOf(folder);
  if (main === null) return AS_GIVEN;
  const names = main === undefined ? null : secretNames(main);
  return names ? hiding(names.map((name) => env[name] ?? '')) : UNKNOWN;
}
