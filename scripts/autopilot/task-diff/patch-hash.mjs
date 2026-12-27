// The id of a change: a SHA-1 over the bytes of its diff without what a plain rebase moves: the hunk header lines and the blob ids of a text file. Inside a hunk git starts every line with a space, `+`, `-` or a backslash, so a line that starts otherwise is a header.

import { createHash } from 'node:crypto';

const BLOB_IDS = /^index [0-9a-f]+\.\.[0-9a-f]+/;

const isHunkHeader = (line) => line.startsWith('@@ ');
const isIndexOfText = (line, next) => line.startsWith('index ') && Boolean(next?.startsWith('--- '));

function withoutBlobIds(line, at, lines) {
  return isIndexOfText(line, lines[at + 1]) ? line.replace(BLOB_IDS, 'index') : line;
}

/** The id, 40 hex characters, of a diff read as latin1 with full blob ids; null for an empty one. */
export function patchHash(diff) {
  if (diff === '') return null;
  const kept = diff.split('\n').map(withoutBlobIds).filter((line) => !isHunkHeader(line));
  return createHash('sha1').update(kept.join('\n'), 'latin1').digest('hex');
}
