// The records whose folder is gone that stand in the way of a branch's new worktree: the branch's own are removed one by one with git, any other is left as it is with a reason.

import { lstatSync } from 'node:fs';
import { run } from '../../shell.mjs';
import { pathKey } from './folder.mjs';
import { otherHeadRefusal } from './ownership.mjs';

const BEGIN_LEFT = 'begin left it as it is.';

function present(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

const lastLine = (result) => (result.stderr || result.stdout).trim().split('\n').at(-1).slice(0, 300);

function ownRefusal(record, branch) {
  if (present(record.path)) return `${record.path} is not a folder, yet git of this project names the worktree of ${branch} there; ${BEGIN_LEFT}`;
  return record.locked ? `${record.path} is the locked worktree of ${branch}, whose folder is gone; ${BEGIN_LEFT}` : null;
}

/** Removes the branch's own records whose folder is gone, so its worktree can be made at `path`; answers the reason and removes nothing when a record at `path` is not the branch's own, or one of its own is locked or names something that is not a folder. */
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
