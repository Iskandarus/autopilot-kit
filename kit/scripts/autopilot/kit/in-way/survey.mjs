// The files in an update's way: what each is, why the user's permission does not cover it, and what the update does with it once allowed.

import * as nodeFs from 'node:fs';
import { symlinkOnTheWay } from '../apply.mjs';
import { onDisk, sameContent } from '../project.mjs';
import { heldByGit } from './held.mjs';

/** What is on disk at each path of `root`, read once, so a plan and its writes speak of the same bytes. */
export function diskReader(root, fs = nodeFs) {
  const seen = new Map();
  return (path) => {
    if (!seen.has(path)) seen.set(path, onDisk(root, path, fs));
    return seen.get(path);
  };
}

/** The files of `locked`, path to hash, that the project edited or removed. */
export function changedInProject(locked, diskAt) {
  const found = [];
  for (const [path, hash] of locked) {
    const disk = diskAt(path);
    if (disk.kind === 'absent') found.push({ path, kind: 'removed' });
    else if (disk.kind !== 'file' || !sameContent(disk.bytes, hash)) found.push({ path, kind: 'edited' });
  }
  return found;
}

/** The files of `shipped`, path to hash, that the kit did not hold before and the project already has with other content. */
export function alreadyThere(locked, shipped, diskAt) {
  const found = [];
  for (const [path, hash] of shipped) {
    const disk = diskAt(path);
    if (!locked.has(path) && disk.kind !== 'absent' && !(disk.kind === 'file' && sameContent(disk.bytes, hash))) found.push({ path, kind: 'already-there', folder: disk.kind === 'other' });
  }
  return found;
}

const blocked = (blockedBy, more = {}) => ({ blockedBy, outcome: null, ...more });
const covered = (outcome) => ({ blockedBy: null, outcome });

function verdict(root, { path, kind }, { shipped, keeps, diskAt, fs = nodeFs }) {
  if (kind === 'project-owned') return blocked('project-owned');
  const ships = shipped.has(path);
  if (!ships && (kind === 'removed' || keeps(path))) return covered('none');
  const disk = diskAt(path);
  if (disk.kind === 'other') return blocked('not-a-file');
  const link = symlinkOnTheWay(fs, root, path);
  if (link) return blocked('symlink', { link });
  if (kind === 'removed') return covered('put-back');
  return covered(ships ? 'replaced' : 'removed');
}

/** One entry per path of `found`, the first kind named for it, with its verdict and the tag that shipped its bytes; `keeps` says which dropped files stay the project's, and `compare` answers the tag of each file, by path. */
export function judged(root, found, { shipped, keeps, diskAt, compare, fs }) {
  const first = new Map();
  for (const item of found) if (!first.has(item.path)) first.set(item.path, item);
  const entries = [...first.values()].map((item) => ({ ...item, ...verdict(root, item, { shipped, keeps, diskAt, fs }), shippedIn: null }));
  const readable = entries.filter(({ path, kind, blockedBy }) => !blockedBy && kind !== 'removed' && diskAt(path).kind === 'file');
  if (readable.length === 0) return entries;
  const tagOf = compare(readable.map(({ path }) => ({ path, bytes: diskAt(path).bytes })));
  const overwritten = readable.filter(({ path, outcome }) => outcome !== 'none' && !tagOf.has(path) && !sameContent(diskAt(path).bytes, shipped.get(path))).map(({ path }) => path);
  const isHeld = heldByGit(root, overwritten);
  const lost = new Set(overwritten.filter((path) => !isHeld(path, diskAt(path).bytes)));
  return entries.map((entry) => ({ ...entry, shippedIn: tagOf.get(entry.path) ?? null, ...(lost.has(entry.path) ? blocked('uncommitted') : {}) }));
}
