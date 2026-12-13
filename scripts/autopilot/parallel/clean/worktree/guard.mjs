// The checks every removal passes before anything is removed: what is named is never a registered worktree, the main folder or a folder with a .git, and a file of a worktree goes only from a named cache.

import { existsSync, lstatSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { insideKey, pathKey } from './layout.mjs';

export const RECENT_MS = 10 * 60 * 1000;

export const taskFolderName = (name, roles) => roles.some((role) => name.startsWith(`${role}-`) && name.length > role.length + 1);

const exists = (path) => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

const statOrNull = (path, guardStat) => {
  try {
    return guardStat(path);
  } catch {
    return null;
  }
};

function refuseFolder(item, layout, guardStat) {
  if (!taskFolderName(basename(item.path), layout.roles)) return 'its name is not <role>-<slug> of a configured role';
  const stat = statOrNull(item.path, guardStat);
  if (!stat) return 'it is gone';
  if (stat.isSymbolicLink() || !stat.isDirectory()) return 'it is not a plain folder';
  if (exists(join(item.path, '.git'))) return 'it holds a .git';
  return null;
}

function refuseFile(item, guardStat) {
  if (basename(item.path).startsWith('.')) return 'it is a dotfile';
  const stat = statOrNull(item.path, guardStat);
  if (!stat) return 'it is gone';
  return stat.isFile() && !stat.isSymbolicLink() ? null : 'it is not a plain file';
}

function refuseCache(item, layout) {
  const parent = pathKey(dirname(item.path));
  const home = layout.qaFolders.find((qa) => layout.caches.some((cache) => pathKey(layout.cachePath(qa, cache)) === parent && insideKey(parent, pathKey(qa))));
  if (!home) return 'its folder is not a named cache of a QA folder';
  return exists(item.path) ? null : 'it is gone';
}

function refuseRecord(item, layout) {
  const record = layout.registered.find((candidate) => candidate.key === pathKey(item.path));
  if (!record) return 'git names no worktree there';
  if (record.locked) return 'the record is locked';
  return existsSync(item.path) ? 'its folder exists' : null;
}

export function refusal(item, layout, guardStat = lstatSync) {
  if (!isAbsolute(item.path) || resolve(item.path) !== item.path) return 'the path is not absolute and plain';
  const key = pathKey(item.path);
  if (key === layout.rootKey || insideKey(layout.rootKey, key)) return 'it is, or holds, the main folder';
  if (layout.registered.some((record) => record.key !== key && insideKey(record.key, key))) return 'it holds a registered worktree';
  if (item.kind === 'record') return refuseRecord(item, layout);
  if (layout.isRegistered(item.path)) return 'git names a worktree there';
  if (item.kind === 'cache') return refuseCache(item, layout);
  if (pathKey(dirname(item.path)) !== layout.dirKey) return 'it is not at the root of the worktree folder';
  if (!exists(item.path)) return 'it is gone';
  return item.kind === 'folder' ? refuseFolder(item, layout, guardStat) : refuseFile(item, guardStat);
}
