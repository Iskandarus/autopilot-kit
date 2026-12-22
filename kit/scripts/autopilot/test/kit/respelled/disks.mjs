// Two disks for the kit command, the same on every system: one that ignores the case of letters in names and one that keeps it.

import { TEMP } from '../../support/temp.mjs';
import * as nodeFs from 'node:fs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

const PATHS_OF = { existsSync: 1, statSync: 1, lstatSync: 1, readFileSync: 1, readdirSync: 1, writeFileSync: 1, copyFileSync: 2, renameSync: 2, unlinkSync: 1, rmSync: 1, mkdirSync: 1, rmdirSync: 1 };

const mapped = (place) => Object.fromEntries(Object.entries(PATHS_OF).map(([name, count]) => [name, (...args) => nodeFs[name](...args.map((arg, index) => (index < count ? place(arg) : arg)))]));

function namesIn(folder) {
  try {
    return nodeFs.readdirSync(folder);
  } catch {
    return [];
  }
}

/** A disk on which a name reaches the entry of `root` that differs from it only by letter case, and that entry keeps its spelling. */
export function foldingDisk(root) {
  const place = (path) => {
    const inside = relative(root, path);
    if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) return path;
    return inside.split(sep).reduce((folder, part) => {
      const names = namesIn(folder);
      return join(folder, names.includes(part) ? part : names.find((name) => name.toLowerCase() === part.toLowerCase()) ?? part);
    }, root);
  };
  return { ...nodeFs, ...mapped(place) };
}

function keepsCase() {
  const folder = mkdtempSync(join(TEMP, 'keeps-case-'));
  writeFileSync(join(folder, 'name'), '');
  return !nodeFs.existsSync(join(folder, 'NAME'));
}

const STAND_IN = '.stand-in';

/** A disk on which `path` of `root` is a file apart from the one that differs from it by letter case: the real one where it keeps the case, else one with a stand-in file for `path`. */
export function keepingDisk(root, path) {
  if (keepsCase()) return nodeFs;
  const apart = join(root, path);
  const disk = mapped((asked) => (asked === apart ? `${apart}${STAND_IN}` : asked));
  const listed = (name) => (name === `${basename(apart)}${STAND_IN}` ? basename(apart) : name);
  return { ...nodeFs, ...disk, readdirSync: (folder, ...rest) => (folder === dirname(apart) ? nodeFs.readdirSync(folder, ...rest).map(listed) : nodeFs.readdirSync(folder, ...rest)) };
}
