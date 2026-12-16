import { commentOnce } from '../parallel/issues.mjs';
import { STATUS } from '../parallel/project.mjs';
import { assignBranchRole, moveTask } from '../parallel/tasks.mjs';
import { openWorktree } from '../parallel/worktrees.mjs';
import { withPlaces } from '../parallel/places/held.mjs';
import { currentJournal, writeTaskLines } from '../run/journal.mjs';
import { logEvent } from '../run/events.mjs';
import { beginHere } from '../solo/here.mjs';
import { ARCHIVED_REASON } from './board.mjs';

function takenFromBacklogNote(root, number) {
  try {
    commentOnce(root, number, 'Taken from Backlog by the autopilot because Todo had nothing to start.', 'taken-from-backlog');
    return null;
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

export async function begin(context, [number, branch, ...flags]) {
  if (!/^[1-9]\d*$/.test(number ?? '')) return { ok: false, reason: 'Name the issue by its number: begin <issue> <branch> [--here].' };
  if (flags.some((flag) => flag !== '--here')) return { ok: false, reason: 'begin takes only --here after the branch.' };
  return withPlaces(context, number, () => (flags.includes('--here') ? beginHere(context, number, branch) : beginInWorktree(context, number, branch)));
}

async function beginInWorktree(context, number, branch) {
  const worktree = openWorktree(context.root, branch);
  if (worktree.reason) return { ok: false, reason: worktree.reason };
  const journal = currentJournal(context.root);
  if (journal) {
    logEvent(context.root, 'begin', { issue: Number(number), branch, worktree: worktree.path }, journal);
    writeTaskLines(journal, number, [`- branch: ${branch}`, `- worktree: ${worktree.path}`]);
  }
  const moved = await moveTask(context, number, 'progress');
  if (moved.archived) return { ok: false, archived: true, reason: ARCHIVED_REASON, ...worktree };
  const note = moved.from === STATUS.backlog ? takenFromBacklogNote(context.root, number) : null;
  const agent = assignBranchRole(context, number, branch, moved.opened);
  return { ok: true, ...worktree, ...(agent ? { agent } : {}), ...(note ? { comment: note } : {}) };
}
