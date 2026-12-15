// What a merge leaves to tidy, the same for a press in the bot and a merge on GitHub: main pulled, the worktree and the branch removed, the log, and the parts of the entry in `merged`.

import { cleanTree } from '../../gates.mjs';
import { logEvent } from '../../run/events.mjs';
import { run } from '../../shell.mjs';
import { closeWorktree } from '../worktrees.mjs';

/** Fast-forwards the main folder to `origin/main`; false, with the folder as it is, when it is off main, not clean or refused by git. */
export function pullMain(root) {
  const branch = run('git', ['branch', '--show-current'], { cwd: root });
  if (!branch.ok || branch.stdout.trim() !== 'main' || !cleanTree(root)) return false;
  return run('git', ['pull', '--ff-only'], { cwd: root }).ok;
}

/** Pulls main, then removes the worktree and the branch, unless `keptFor()` answers the `{path, reason}` both are left for; the keys of the entry that say so. */
export function tidyFolders(root, branch, keptFor = () => null) {
  const pulled = pullMain(root);
  const stuck = branch ? keptFor() ?? closeWorktree(root, branch) : null;
  return { pulled, ...(stuck ? { worktreeNotRemoved: stuck } : {}) };
}

/** The keys of the entry for the marked ledger, `cardArchived` for a card left as it stood and, only when it was not cleared, the Agent of the card. */
export const closedKeys = ({ agent, archived }, ledger) => ({ ...(agent.ok ? {} : { agent }), ledger, ...(archived ? { cardArchived: true } : {}) });

export const logMerged = (root, issue, pr) => logEvent(root, 'merged', { issue, pr });
