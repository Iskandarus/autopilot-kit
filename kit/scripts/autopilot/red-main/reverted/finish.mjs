// What follows the merge by the session of its own revert: the reverted task open again in Todo with the reopened label, a revert round, one comment naming the revert and the red check, and the tasks built on top told or blocked, each marked once done.

import { reasonOf } from '../../issues/args.mjs';
import { REOPENED_LABEL, addLabel, commentOnce, issueState, issueView, reopenIssue } from '../../parallel/issues.mjs';
import { moveTaskOrFail } from '../../parallel/tasks.mjs';
import { logEvent, logOwnerEvent } from '../../run/events.mjs';
import { openState, tryRead } from '../../service/state.mjs';
import { text } from '../../service/texts.mjs';
import { REVERT_ROUND, logRound } from '../../shift/rounds.mjs';
import { git } from '../../shell.mjs';
import { revertedIn } from '../revert.mjs';
import { pullOfSubject } from '../since.mjs';
import { tellBuiltOnTop } from './on-top.mjs';

const SHORT = 12;
const ROW_REASON = 'Reverted after it turned main red.';

/** The merge `pull` reverts as `{sha, pr}` and the `failures` baseline kept for its branch, none when the state lost them. */
function revertedOf(context, pull) {
  const sha = revertedIn(git(['log', '-1', '--format=%B', pull.head], context.root));
  const pr = pullOfSubject(git(['log', '-1', '--format=%s', sha], context.root));
  const kept = tryRead(() => openState(context.stateDir, context.stateLock).data.reverts?.[pull.branch]).value;
  return { sha, pr, failures: kept?.sha === sha && Array.isArray(kept.failures) ? kept.failures : [] };
}

const commentText = (pull, { sha, pr, failures }) => `PR #${pr} is reverted by #${pull.number}: main was red at ${sha.slice(0, SHORT)}${failures.length > 0 ? ` on ${failures.join(', ')}` : ''}. The task is open again: start it over on origin/main.`;

async function reopenTask(context, number) {
  const { root, service } = context;
  if (!issueState(root, number).open) reopenIssue(root, number);
  addLabel(root, number, REOPENED_LABEL);
  const moved = await moveTaskOrFail(context, number, 'todo');
  if (!moved.row) await service.addRow({ issue: number, title: issueView(root, number).title, position: 1, status: 'todo', reason: ROW_REASON });
}

/** Logs the event of the revert the session merged; true once written. */
export function logReverted(root, number, pull) {
  let logged = false;
  logOwnerEvent(() => {
    logEvent(root, 'reverted', { issue: number, pr: pull.number, auto: true });
    logged = true;
  }, `reverted event of issue ${number} (PR ${pull.number})`, 'The revert is merged all the same; the figures of the run miss it.');
  return logged;
}

/** Does what is left after the revert `pull` of issue `number` merged, setting each mark of `done` it finished: `{rebaseTold, blocked}` of the tasks built on top, `notDone` with the reason of each step that failed or could not start. */
export async function finishRevert(context, number, pull, done) {
  const notDone = [];
  let reverted = null;
  try {
    reverted = revertedOf(context, pull);
  } catch (error) {
    notDone.push(`reverted: ${reasonOf(error)}`);
  }
  let onTop = {};
  const once = async (mark, act) => {
    if (done[mark]) return;
    try {
      await act();
      done[mark] = true;
    } catch (error) {
      notDone.push(`${mark}: ${reasonOf(error)}`);
    }
  };
  await once('reopened', () => reopenTask(context, number));
  await once('round', () => logRound(context.root, number, REVERT_ROUND));
  if (reverted) {
    await once('commented', () => commentOnce(context.root, number, commentText(pull, reverted), `revert ${pull.number}`));
    await once('onTop', async () => {
      onTop = await tellBuiltOnTop(context, number, { pr: reverted.pr, sha: reverted.sha, revert: pull.number });
    });
  }
  return { ...(reverted ? { reverted: reverted.pr } : {}), ...onTop, ...(notDone.length > 0 ? { notDone } : {}) };
}

/** The merge of a revert by the session: what it logs, what it tells the owner and what follows it. */
export const REVERT_MERGE = {
  log: logReverted,
  notice: (pull) => text('revertedBySession', { url: pull.url, title: pull.title, pr: pull.number }),
  after: finishRevert,
};
