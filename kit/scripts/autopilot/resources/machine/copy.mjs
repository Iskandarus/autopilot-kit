// Reads what stands where the machine's copy goes: nothing, the kit's own copy with its tag and its missing files, or a path the kit did not place.

import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENTRY, ENTRY_BYTES, STAMP, TREE } from './layout.mjs';

const HASH = /^[0-9a-f]{64}$/;
const SAFE_SEGMENT = /^(?!\.{1,2}$)[^\\/:]+$/;

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const local = (dir, path) => join(dir, ...path.split('/'));

function statOf(file) {
  try {
    return lstatSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

const validPath = (path) => path === ENTRY || (path.startsWith(`${TREE}/`) && path.split('/').every((segment) => SAFE_SEGMENT.test(segment)));

/** The stamp's `{tag, files}`, or null when it is missing or not a stamp of the kit. */
function readStamp(dir) {
  let stamp;
  try {
    stamp = JSON.parse(readFileSync(local(dir, STAMP), 'utf8'));
  } catch {
    return null;
  }
  const files = stamp?.files;
  const valid = typeof stamp?.tag === 'string' && stamp.tag !== '' && files !== null && typeof files === 'object' && !Array.isArray(files)
    && Object.entries(files).every(([path, hash]) => validPath(path) && HASH.test(hash));
  return valid ? { tag: stamp.tag, files } : null;
}

/** The first link or unstamped file under the tree folder, or null; a link is never followed. */
function strayIn(dir, folder, stamped) {
  for (const entry of readdirSync(local(dir, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = `${folder}/${entry.name}`;
    if (entry.isSymbolicLink()) return path;
    if (entry.isDirectory()) {
      const stray = strayIn(dir, path, stamped);
      if (stray) return stray;
    } else if (path !== STAMP && !(path in stamped)) return path;
  }
  return null;
}

/** What stands in `dir`: `{kind: 'none'}`, `{kind: 'foreign', path}`, or `{kind: 'kit', tag, files, missing}`, its tag null for the kit's entry alone. */
export function inspectCopy(dir) {
  const foreign = (path) => ({ kind: 'foreign', path: path === '' ? dir : local(dir, path) });
  const top = statOf(dir);
  if (!top) return { kind: 'none' };
  if (top.isSymbolicLink() || !top.isDirectory()) return foreign('');
  const entry = statOf(local(dir, ENTRY));
  const tree = statOf(local(dir, TREE));
  if (entry && !entry.isFile()) return foreign(ENTRY);
  if (tree && (tree.isSymbolicLink() || !tree.isDirectory())) return foreign(TREE);
  if (!entry && !tree) return { kind: 'none' };
  if (!tree && readFileSync(local(dir, ENTRY)).equals(ENTRY_BYTES)) return { kind: 'kit', tag: null, files: {}, missing: [TREE] };
  const stamp = tree ? readStamp(dir) : null;
  if (!stamp) return foreign(entry ? ENTRY : statOf(local(dir, STAMP)) ? STAMP : TREE);
  const stray = strayIn(dir, TREE, stamp.files);
  if (stray) return foreign(stray);
  const missing = [];
  for (const [path, hash] of Object.entries(stamp.files)) {
    const found = statOf(local(dir, path));
    if (!found) missing.push(path);
    else if (!found.isFile() || sha256(readFileSync(local(dir, path))) !== hash) return foreign(path);
  }
  return { kind: 'kit', tag: stamp.tag, files: stamp.files, missing };
}
