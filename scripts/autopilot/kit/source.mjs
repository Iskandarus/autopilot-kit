// Reads one tag of the kit's source repository into a temp folder: its commit, its manifest, and the bytes and hash of every kit file and seed.

import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { git, lines, mustGit, refuse } from './git.mjs';
import { MANIFEST_FILE, classify, readManifest } from './manifest.mjs';

const TAG = /^[A-Za-z0-9_][A-Za-z0-9_.+/-]*$/;

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function checkNames(source, tag) {
  if (typeof source !== 'string' || source === '' || source.startsWith('-')) refuse('no source is named: give it with --from');
  if (typeof tag !== 'string' || !TAG.test(tag) || tag.includes('..') || tag.endsWith('/')) refuse(`${tag} is not a tag name`);
}

function tree(bare, commit) {
  return lines(mustGit(['ls-tree', '-r', '-z', '--full-tree', commit], { cwd: bare }), '\0').map((line) => {
    const [meta, path] = line.split('\t');
    const [mode, type, object] = meta.split(' ');
    return { mode, type, object, path };
  }).filter((entry) => entry.type === 'blob' || entry.type === 'commit');
}

function readBlobs(bare, entries) {
  const out = mustGit(['cat-file', '--batch'], { cwd: bare, input: entries.map((entry) => entry.object).join('\n') + '\n' });
  let at = 0;
  for (const entry of entries) {
    const end = out.indexOf(0x0a, at);
    const size = Number(String(out.subarray(at, end)).split(' ')[2]);
    entry.bytes = out.subarray(end + 1, end + 1 + size);
    entry.hash = sha256(entry.bytes);
    at = end + 1 + size + 1;
  }
}

/** The tag of the source as `{commit, kit, seeds}`, fetched into `folder`; refuses a source or a tag that does not exist. */
export function readTag(source, tag, folder) {
  checkNames(source, tag);
  const listed = git(['ls-remote', '--tags', source, `refs/tags/${tag}`]);
  if (!listed.ok) refuse(`the source ${source} does not exist or cannot be read`);
  if (!lines(listed.stdout).some((line) => line.split('\t')[1] === `refs/tags/${tag}`)) refuse(`the tag ${tag} does not exist in ${source}`);
  const bare = join(folder, 'source.git');
  mustGit(['init', '-q', '--bare', bare]);
  mustGit(['fetch', '-q', '--depth', '1', '--no-tags', source, `+refs/tags/${tag}:refs/tags/${tag}`], { cwd: bare });
  const commit = String(mustGit(['rev-parse', `refs/tags/${tag}^{commit}`], { cwd: bare })).trim();
  const entries = tree(bare, commit);
  const manifestEntry = entries.find((entry) => entry.path === MANIFEST_FILE && entry.type === 'blob');
  if (!manifestEntry) refuse(`the tag ${tag} of ${source} holds no ${MANIFEST_FILE}`);
  readBlobs(bare, [manifestEntry]);
  const { kit, seeds } = classify(readManifest(manifestEntry.bytes), entries);
  readBlobs(bare, [...kit.values(), ...seeds.values()]);
  return { commit, kit, seeds };
}
