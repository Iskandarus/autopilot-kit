// Reads one tag of the kit's source repository into a temp folder: its commit, its manifest, and the bytes and hash of every kit file and seed.

import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { batchedObjects, blobContent, git, gitFailure, lines, mustGit, refuse } from './git.mjs';
import { MANIFEST_FILE, classify, readManifest } from './manifest.mjs';

const TAG = /^[A-Za-z0-9_][A-Za-z0-9_.+/-]*$/;

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function checkNames(source, tag) {
  if (typeof source !== 'string' || source === '' || source.startsWith('-')) refuse('no source is named: give it with --from', 'bad-source-name');
  if (typeof tag !== 'string' || !TAG.test(tag) || tag.includes('..') || tag.endsWith('/')) refuse(`${tag} is not a tag name`, 'bad-tag-name');
}

export function sourceGit(args, options) {
  const result = git(args, options);
  if (!result.ok) refuse(gitFailure(args, result), 'source-unreadable');
  return result.stdout;
}

function tree(bare, commit) {
  return lines(sourceGit(['ls-tree', '-r', '-z', '--full-tree', commit], { cwd: bare }), '\0').map((line) => {
    const [meta, path] = line.split('\t');
    const [mode, type, object] = meta.split(' ');
    return { mode, type, object, path };
  }).filter((entry) => entry.type === 'blob' || entry.type === 'commit');
}

/** The objects `names` name in the repository `bare`, in their order, null where it holds none; asks git once. */
export const objectsAt = (bare, names) => batchedObjects(sourceGit(['cat-file', '--batch'], { cwd: bare, input: names.map((name) => `${name}\n`).join('') }));

/** The contents of the blobs `names` name, as `objectsAt` answers them. */
export const blobsAt = (bare, names) => objectsAt(bare, names).map(blobContent);

function readBlobs(bare, entries) {
  const blobs = blobsAt(bare, entries.map((entry) => entry.object));
  entries.forEach((entry, index) => {
    entry.bytes = blobs[index];
    entry.hash = sha256(entry.bytes);
  });
}

/** Fetches the tags `pattern` names, without their history, into the bare repository of `folder` and answers its path. */
export function fetchTags(source, pattern, folder) {
  const bare = join(folder, 'source.git');
  mustGit(['init', '-q', '--bare', bare]);
  sourceGit(['fetch', '-q', '--depth', '1', '--no-tags', source, `+refs/tags/${pattern}:refs/tags/${pattern}`], { cwd: bare });
  return bare;
}

/** The tag of the source as `{commit, kit, seeds}`, fetched into `folder`; refuses a source or a tag that does not exist. */
export function readTag(source, tag, folder) {
  checkNames(source, tag);
  const listed = git(['ls-remote', '--tags', source, `refs/tags/${tag}`]);
  if (!listed.ok) refuse(`the source ${source} does not exist or cannot be read`, 'source-unreadable');
  if (!lines(listed.stdout).some((line) => line.split('\t')[1] === `refs/tags/${tag}`)) refuse(`the tag ${tag} does not exist in ${source}`, 'tag-missing');
  const bare = fetchTags(source, tag, folder);
  const commit = String(sourceGit(['rev-parse', `refs/tags/${tag}^{commit}`], { cwd: bare })).trim();
  const entries = tree(bare, commit);
  const manifestEntry = entries.find((entry) => entry.path === MANIFEST_FILE && entry.type === 'blob');
  if (!manifestEntry) refuse(`the tag ${tag} of ${source} holds no ${MANIFEST_FILE}`, 'manifest-missing');
  readBlobs(bare, [manifestEntry]);
  const { kit, seeds } = classify(readManifest(manifestEntry.bytes), entries);
  readBlobs(bare, [...kit.values(), ...seeds.values()]);
  return { commit, kit, seeds };
}
