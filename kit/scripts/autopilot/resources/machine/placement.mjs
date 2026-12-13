// Places the queue command of a kit tag as the machine's copy: a newer release tag replaces an older copy, and a path the kit did not place is never written over.

import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { compareReleases, parseRelease } from '../../newer-kit/release.mjs';
import { dropLock, takeLock } from '../store.mjs';
import { inspectCopy, sha256 } from './copy.mjs';
import { ENTRY, ENTRY_BYTES, LOCK, QUEUE_COMMAND, STAMP, TREE, inTree, machineFolder } from './layout.mjs';

const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
const RETRY_MS = 3000;
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LEFTOVER = new RegExp(`^(?:${literal(TREE)}\\.\\d+-[0-9a-f]{8}\\.(?:new|old)|${literal(ENTRY)}\\.\\d+\\.[0-9a-f]{8}\\.tmp)$`);

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function retried(action) {
  const deadline = Date.now() + RETRY_MS;
  for (;;) {
    try {
      return action();
    } catch (error) {
      if (!BUSY.includes(error.code) || Date.now() > deadline) throw error;
      pause(20);
    }
  }
}

/** How the tag `next` stands to the copy's tag `placed`: 'same', 'newer', 'older' or 'unordered'. */
export function standing(placed, next) {
  if (placed === next) return 'same';
  if (!parseRelease(next)) return 'unordered';
  if (!parseRelease(placed)) return 'newer';
  const order = compareReleases(placed, next);
  return order === 0 ? 'same' : order < 0 ? 'newer' : 'older';
}

const local = (dir, path) => join(dir, ...path.split('/'));

function writeTree(staging, tag, tree) {
  const files = { [ENTRY]: sha256(ENTRY_BYTES) };
  for (const [path, bytes] of tree) {
    const target = join(staging, ...path.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
    files[`${TREE}/${path}`] = sha256(bytes);
  }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(local(staging, STAMP.slice(TREE.length + 1)), `${JSON.stringify({ tag, files: sorted }, null, 2)}\n`);
}

function writeEntry(dir) {
  const target = local(dir, ENTRY);
  const temp = `${target}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(temp, ENTRY_BYTES);
    retried(() => renameSync(temp, target));
  } finally {
    rmSync(temp, { force: true });
  }
}

/** Writes the tree in a staging folder beside the copy and swaps it in whole, putting the old tree back when the swap fails. */
function swapIn(dir, tag, tree, hadTree) {
  const suffix = `${process.pid}-${randomBytes(4).toString('hex')}`;
  const target = local(dir, TREE);
  const staging = `${target}.${suffix}.new`;
  const old = `${target}.${suffix}.old`;
  let oldIsTheOnlyTree = false;
  try {
    writeTree(staging, tag, tree);
    if (hadTree) retried(() => renameSync(target, old));
    try {
      retried(() => renameSync(staging, target));
    } catch (error) {
      if (hadTree) {
        oldIsTheOnlyTree = true;
        retried(() => renameSync(old, target));
        oldIsTheOnlyTree = false;
      }
      throw error;
    }
    writeEntry(dir);
  } finally {
    rmSync(staging, { recursive: true, force: true, maxRetries: 3 });
    if (!oldIsTheOnlyTree) rmSync(old, { recursive: true, force: true, maxRetries: 3 });
  }
}

function absent(path) {
  try {
    lstatSync(path);
    return false;
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
}

/** Puts back a tree a crashed swap left moved aside, then removes the staging folders and entry temp files crashed runs left. */
function recoverCrashed(dir) {
  if (absent(dir)) return;
  const top = lstatSync(dir);
  if (top.isSymbolicLink() || !top.isDirectory()) return;
  const leftovers = readdirSync(dir, { withFileTypes: true })
    .filter((found) => LEFTOVER.test(found.name) && (found.isDirectory() || found.isFile()))
    .map((found) => join(dir, found.name))
    .sort();
  const movedAside = leftovers.find((path) => path.endsWith('.old'));
  if (movedAside && absent(local(dir, TREE))) retried(() => renameSync(movedAside, local(dir, TREE)));
  for (const path of leftovers) rmSync(path, { recursive: true, force: true, maxRetries: 3 });
}

/** The files of `kit` (path to bytes) that go into the copy, or null when the kit carries no queue command. */
export function treeOf(kit) {
  if (!kit.has(QUEUE_COMMAND)) return null;
  return new Map([...kit].filter(([path]) => inTree(path)).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Places the copy of `tag` from `kit` (path to bytes) in `dir`; answers `{status, line}`, status none, placed, current, kept, refused or failed. */
export function placeCopy(tag, kit, { dir = machineFolder() } = {}) {
  const entry = join(dir, ENTRY);
  const tree = treeOf(kit);
  if (!tree) return { status: 'none', line: `machine command not placed: ${tag} carries no queue command` };
  let nonce;
  try {
    mkdirSync(dir, { recursive: true });
    nonce = takeLock(join(dir, LOCK));
    recoverCrashed(dir);
    const found = inspectCopy(dir);
    const hasTree = found.kind === 'kit' && found.tag !== null;
    if (found.kind === 'foreign') return { status: 'refused', line: `machine command not placed: ${found.path} is not the kit's` };
    if (hasTree) {
      const how = standing(found.tag, tag);
      if (how === 'same' && found.missing.length === 0) return { status: 'current', line: `machine command already at ${tag}: ${entry}` };
      if (how === 'older') return { status: 'kept', line: `machine command kept at ${found.tag}, newer than ${tag}` };
      if (how === 'unordered') return { status: 'kept', line: `machine command kept at ${found.tag}, not replaced by ${tag}` };
    }
    swapIn(dir, tag, tree, hasTree);
    return { status: 'placed', line: `machine command placed ${tag}: ${entry}` };
  } catch (error) {
    return { status: 'failed', line: `machine command not placed: ${error.message}` };
  } finally {
    if (nonce) {
      try {
        dropLock(join(dir, LOCK), nonce);
      } catch {}
    }
  }
}

/** The line a project's install or update prints for the placement, or none when there is nothing to say. */
export function installLines(tag, kit) {
  const { status, line } = placeCopy(tag, kit);
  return status === 'none' || status === 'current' ? [] : [line];
}
