// Reads a folder tree without following links: whether anything in it changed since a moment, and how many bytes it holds.

import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const entriesOf = (folder) => {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
};

const statOf = (path, stat) => {
  try {
    return stat(path);
  } catch {
    return null;
  }
};

export function changedSince(path, since, stat = lstatSync) {
  const own = statOf(path, stat);
  if (!own) return false;
  if (own.mtimeMs >= since) return true;
  return own.isDirectory() && entriesOf(path).some((name) => changedSince(join(path, name), since, stat));
}

export function treeBytes(path, stat = lstatSync) {
  const own = statOf(path, stat);
  if (!own) return 0;
  if (!own.isDirectory()) return own.size;
  return entriesOf(path).reduce((sum, name) => sum + treeBytes(join(path, name), stat), 0);
}
