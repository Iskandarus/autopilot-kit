// The checks a path of the leftovers ledger passes before clean lists or removes it: never the main folder, a worktree, a project beside it or a path inside a repository beside it, a share, a link, a drive root, the home, temp or resources folder.

import { existsSync, lstatSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { resourcesDir } from '../../../resources/store.mjs';
import { insideKey, pathKey } from '../worktree/layout.mjs';

const WINDOWS = process.platform === 'win32';

const absolute = (value) => (WINDOWS ? /^([A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(value) : value.startsWith('/'));

const plain = (value) => !value.split(/[\\/]/).some((segment) => segment === '.' || segment === '..');

const LONG_PREFIX = /^[\\/]{2}\?[\\/](?=[A-Za-z]:[\\/])/;

const local = (path) => (WINDOWS ? path.replace(LONG_PREFIX, '') : path);

const onDrive = (path) => /^[A-Za-z]:[\\/]/.test(local(path));

const ON_SHARE = 'on a share';

/** True when every key of a path is on a drive, as it must be on Windows to compare with the paths of this machine. */
export const keysOnDrive = (keys) => !WINDOWS || keys.every(onDrive);

/** True when a path can be compared with the paths of this machine: absolute, and on Windows a drive-letter path. */
export const comparable = (path) => typeof path === 'string' && absolute(path) && (!WINDOWS || onDrive(path));

export const writtenKey = (path) => (WINDOWS ? resolve(local(path)).toLowerCase() : resolve(path));

/** The written and the real form of a path, so a check holds whichever way the path is reached. */
export const keysOf = (path) => [...new Set([writtenKey(path), pathKey(local(path))])];

export const realPathUnreadable = (error) => `its real path cannot be read: ${error.code ?? error.message.slice(0, 100)}`;

const isRoot = (key) => dirname(key) === key;

const linked = (path) => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return null;
  }
};

const pairs = (keys, places) => keys.flatMap((key) => places.flat().map((place) => [key, place]));
const is = (keys, places) => pairs(keys, places).some(([key, place]) => key === place);
const holds = (keys, places) => pairs(keys, places).some(([key, place]) => insideKey(place, key));
const inside = (keys, places) => pairs(keys, places).some(([key, place]) => insideKey(key, place));
const childOf = (keys, places) => pairs(keys, places).some(([key, place]) => dirname(key) === place && key !== place);
const touches = (keys, places) => is(keys, places) || holds(keys, places) || inside(keys, places);

const childHolding = (key, place) => join(place, key.slice(place.length).split(sep).find(Boolean));
const inRepositoryOf = (keys, places) => pairs(keys, places).some(([key, place]) => insideKey(key, place) && existsSync(join(childHolding(key, place), '.git')));

/** Why a ledger path must not be removed, or null; a refusal of the path's form comes before any look at the disk. */
export function formRefusal(path) {
  if (typeof path !== 'string' || !absolute(path)) return 'the path is relative';
  if (WINDOWS && !onDrive(path)) return ON_SHARE;
  return plain(path) ? null : 'the path is not plain';
}

/** A check of ledger paths against the places of the main folder `layout` and of this machine. */
export function ledgerGuard(layout, env = process.env) {
  const places = {
    main: [keysOf(layout.root)],
    parent: [keysOf(dirname(layout.root))],
    worktrees: layout.registered.map((record) => keysOf(record.path)),
    folder: [keysOf(layout.dir)],
    home: [keysOf(homedir())],
    temp: [keysOf(tmpdir())],
    resources: [keysOf(resourcesDir(env))],
  };
  return (path) => {
    const form = formRefusal(path);
    if (form) return form;
    const link = linked(path);
    if (link === null) return 'it is gone';
    if (link) return 'it is a junction or symlink';
    let keys;
    try {
      keys = keysOf(path);
    } catch (error) {
      return realPathUnreadable(error);
    }
    if (!keysOnDrive(keys)) return ON_SHARE;
    if (keys.some(isRoot)) return 'it is the root of a drive';
    if (keys.some((key) => isRoot(dirname(key)))) return 'it lies right under the root of a drive';
    if (touches(keys, places.main)) return 'it is, holds or lies inside the main folder';
    if (touches(keys, places.worktrees)) return 'it is, holds or lies inside a registered worktree';
    if (touches(keys, places.folder)) return 'it is, holds or lies inside the worktree folder';
    if (childOf(keys, places.parent)) return 'it is a project beside the main folder';
    if (inRepositoryOf(keys, places.parent)) return 'inside another repository';
    if (is(keys, places.home) || holds(keys, places.home) || childOf(keys, places.home)) return 'it is, holds or lies right inside the home folder';
    if (is(keys, places.resources) || holds(keys, places.resources) || childOf(keys, places.resources)) return 'it is, holds or lies right inside the resources folder';
    if (is(keys, places.temp) || holds(keys, places.temp)) return 'it is or holds the temp folder';
    return null;
  };
}
