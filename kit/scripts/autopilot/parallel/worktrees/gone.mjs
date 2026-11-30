// The records whose folder is gone that stand in the way of a branch's new worktree: the branch's own are removed one by one with git, any other is left as it is with a reason.

import { lstatSync } from 'node:fs';
import { lastLine, run } from '../../shell.mjs';
import { pathKey } from './folder.mjs';
import { BEGIN_LEFT, otherHeadRefusal } from './ownership.mjs';

const ABSENT_CODES = new Set(['ENOENT', 'ENOTDIR']);

/** `absent`, `present`, or the code of the error that kept `lstat` from telling. */
function pathState(path) {
  try {
    lstatSync(path);
    return 'present';
  } catch (error) {
    return ABSENT_CODES.has(error.code) ? 'absent' : (error.code ?? error.message);
  }
}

function ownRefusal(record, branch) {
  const state = pathState(record.path);
  if (state === 'present') return `${record.path} is not a folder, yet git of this project names the worktree of ${branch} there; ${BEGIN_LEFT}`;
  if (state !== 'absent') return `${record.path} could not be read (${state}), yet git of this project names the worktree of ${branch} there; ${BEGIN_LEFT}`;
  return record.locked ? `${record.path} is the locked worktree of ${branch}, whose folder is gone; ${BEGIN_LEFT}` : null;
}

/** Removes the branch's own records whose folder is gone, so its worktree can be made at `path`; answers the reason and removes nothing when a record at `path` is not the branch's own, or one of its own is locked, names something that is not a folder or a path that cannot be read. */
export function clearGoneRecords(root, records, path, branch) {
  const atPath = records.find((record) => record.key === pathKey(path));
  const other = atPath ? otherHeadRefusal(atPath, path, branch) : null;
  if (other) return other;
  const own = records.filter((record) => record.branch === `refs/heads/${branch}` && record.key !== pathKey(root));
  const refused = own.map((record) => ownRefusal(record, branch)).find(Boolean);
  if (refused) return refused;
  for (const record of own) {
    const removed = run('git', ['worktree', 'remove', record.path], { cwd: root });
    if (!removed.ok) return `git worktree remove ${record.path} failed: ${lastLine(removed)}`;
  }
  return null;
}
