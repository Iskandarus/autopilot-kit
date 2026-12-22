// Where a write lands: the project's root, the open folders and whether a target lies inside one, with links resolved and the Windows forms of a path read.

import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { posix, win32 } from 'node:path';

const CASE_BLIND = ['win32', 'darwin'];

/** The paths of `platform`: its path module, whether the disk can be asked, and whether case counts. */
export function placeOf(platform) {
  return { platform, path: platform === 'win32' ? win32 : posix, onDisk: platform === process.platform, caseBlind: CASE_BLIND.includes(platform) };
}

/** `text` with the Git Bash form `/d/...` read as `D:/...` on Windows. */
export function hostForm(place, text) {
  if (place.platform !== 'win32') return text;
  const drive = /^\/([a-zA-Z])(?=\/|$)/.exec(text);
  return drive ? `${drive[1].toUpperCase()}:${text.slice(2) || '/'}` : text;
}

/** Whether `text` is a Windows path relative to the current folder of a drive, such as `C:kit\a`, which the guard cannot place. */
export const driveRelative = (place, text) => place.platform === 'win32' && /^[a-zA-Z]:(?![\\/])/.test(text);

const separators = (place) => (place.platform === 'win32' ? /[\\/]+/ : /\/+/);

function stateOf(place, path) {
  if (!place.onDisk) return 'absent';
  try {
    lstatSync(path);
  } catch {
    return 'absent';
  }
  return existsSync(path) ? 'present' : 'broken';
}

/** Follows `segments` from `start` one at a time, resolving each link met on disk; null when a link leads nowhere. */
function follow(place, start, segments) {
  let current = start;
  let onDisk = true;
  for (const segment of segments) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      current = place.path.dirname(current);
      continue;
    }
    const next = place.path.join(current, segment);
    const state = onDisk ? stateOf(place, next) : 'absent';
    if (state === 'broken') return null;
    if (state === 'absent') onDisk = false;
    current = state === 'present' ? realpathSync.native(next) : next;
  }
  return current;
}

function walk(place, absolute) {
  const top = place.path.parse(absolute).root;
  return follow(place, top, absolute.slice(top.length).split(separators(place)));
}

/** The real paths a write to `text` from `cwd` reaches: the lexical reading and the one that climbs out of links, or null for a path that cannot be read. */
export function landings(place, cwd, text) {
  const target = hostForm(place, text);
  if (target === '' || driveRelative(place, target)) return null;
  const given = place.path.isAbsolute(target) ? target : cwd === null ? null : `${cwd}${place.path.sep}${target}`;
  if (given === null || !place.path.isAbsolute(given)) return null;
  const lexical = walk(place, place.path.resolve(given));
  const physical = walk(place, given);
  return lexical === null || physical === null ? null : [lexical, physical];
}

/** The real form of a folder that need not exist yet. */
export const realFolder = (place, folder) => walk(place, place.path.resolve(folder));

const comparable = (place, path) => {
  const trimmed = path.length > place.path.parse(path).root.length ? path.replace(/[\\/]+$/, '') : path;
  return place.caseBlind ? trimmed.toLowerCase() : trimmed;
};

/** Whether `path` is `folder` or lies under it. */
export function within(place, path, folder) {
  const inner = comparable(place, path);
  const outer = comparable(place, folder);
  const prefix = /[\\/]$/.test(outer) ? outer : `${outer}${place.path.sep}`;
  return inner === outer || inner.startsWith(prefix);
}

/** Whether every reading of a write to `text` from `cwd` lands inside one of the open `folders`. */
export function opensTo(place, cwd, text, folders) {
  const reached = landings(place, cwd, text);
  return reached !== null && reached.every((path) => folders.some((folder) => within(place, path, folder)));
}

/** The nearest folder from `cwd` up that holds `.git`, else the project folder Claude Code names, else null. */
export function rootOf(place, cwd, projectDir) {
  if (cwd && place.onDisk) {
    for (let folder = place.path.resolve(cwd); ; folder = place.path.dirname(folder)) {
      if (existsSync(place.path.join(folder, '.git'))) return folder;
      if (place.path.dirname(folder) === folder) break;
    }
  }
  return projectDir ? place.path.resolve(hostForm(place, projectDir)) : null;
}

/** Whether `path` is a folder on disk; a path of another platform counts as one. */
export function isFolder(place, path) {
  if (!place.onDisk) return true;
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** `text` as the guard names it: relative to the root with forward slashes when it lies there, else as given. */
export function shown(place, root, cwd, text) {
  const target = hostForm(place, text);
  const base = cwd ?? root;
  if (root === null || base === null || driveRelative(place, target)) return text;
  const relative = place.path.relative(root, place.path.resolve(base, target));
  return relative === '' || relative.startsWith('..') || place.path.isAbsolute(relative) ? text : relative.split(place.path.sep).join('/');
}
