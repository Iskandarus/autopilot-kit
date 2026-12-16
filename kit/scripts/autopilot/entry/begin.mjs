import { authorJudge, isReleased, RELEASE_LABEL } from '../issues/authors.mjs';
import { holdOf } from '../issues/release.mjs';
import { commentOnce, issueRead } from '../parallel/issues.mjs';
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

const lastLine = (error) => error.message.trim().split('\n').at(-1).slice(0, 300);

/** Null when the issue's author is one of the repository's people or the owner's release of it stands, else the answer that refuses it before anything is made. */
function heldRefusal(root, number) {
  let issue;
  try {
    issue = issueRead(root, number);
  } catch (error) {
    return { ok: false, retry: true, reason: `Issue ${number} could not be read, so its author is not known and it was not begun: ${lastLine(error)}. Call begin again.` };
  }
  const judge = authorJudge(root);
  const hold = holdOf(root, judge, number, issue);
  if (!hold.held) return null;
  const { author, association } = issue;
  const warning = [judge.warning(), hold.warning].filter(Boolean).join(' ');
  const opener = `Issue ${number} was opened by ${author ?? 'a deleted account'} (${association ?? 'no association'}), who is not one of the repository's people`;
  const answer = { ok: false, held: true, author, association, ...(warning ? { warning } : {}) };
  if (hold.warning) return { ...answer, retry: true, reason: `${opener}, and whether its body was changed after the label ${RELEASE_LABEL} was set could not be checked, so it was not begun and nothing changed. Call begin again.` };
  const taken = isReleased(issue.labels) ? ` Its body was changed after the label ${RELEASE_LABEL} was set, so the label must be set again.` : '';
  return { ...answer, reason: `${opener}, so it was not begun and nothing changed.${taken} Name it to the owner: only the owner's label ${RELEASE_LABEL} lets it begin.` };
}

export async function begin(context, [number, branch, ...flags]) {
  if (!/^[1-9]\d*$/.test(number ?? '')) return { ok: false, reason: 'Name the issue by its number: begin <issue> <branch> [--here].' };
  if (flags.some((flag) => flag !== '--here')) return { ok: false, reason: 'begin takes only --here after the branch.' };
  const held = heldRefusal(context.root, number);
  if (held) return held;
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
