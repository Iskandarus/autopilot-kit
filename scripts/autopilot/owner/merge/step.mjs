// The step `merge <issue> <pr>`: the session squash-merges a pull request of a plan the owner agreed, only at the head ready approved for it and while every rule still holds, or the revert baseline opened of its own merge, and what ready keeps or drops for it.

import { reasonOf } from '../../issues/args.mjs';
import { isRevertBranch } from '../../red-main/revert.mjs';
import { REVERT_MERGE } from '../../red-main/reverted/finish.mjs';
import { logEvent, logOwnerEvent } from '../../run/events.mjs';
import { toldOwner } from '../../service/api.mjs';
import { checkedEntry, clearPosted, keep, markChecked, tryRead } from '../../service/state.mjs';
import { text } from '../../service/texts.mjs';
import { labelAutoMerged, pullOf, squashMerge } from './github.mjs';
import { fetchOrigin } from './review.mjs';
import { revertRefusal, ruleRefusal } from './rules.mjs';
import { mergedNamesAutoMerge, remoteMain } from './setting.mjs';

const USAGE = 'Usage: merge <issue> <pr>';
const NUMBER = /^[1-9]\d{0,8}$/;

const refusal = (reason) => ({ ok: false, reason });
const retry = (reason) => ({ ok: false, retry: true, reason });

const approvalKey = (number, pr) => `merge ${number} ${pr}`;

const headReason = (pr, now, checked) => `The head of pull request #${pr} is ${now} now, not the checked ${checked}: call ready again.`;

/** The approval ready kept for the merge of `pr` by the session: its `head` and `main`, and the marks of the merge asked and of what followed it; or null. */
const approvalOf = ({ stateDir, stateLock }, number, pr) => checkedEntry(stateDir, approvalKey(number, pr), stateLock);

const keepApproval = ({ stateDir, stateLock }, number, pr, approval) => markChecked(stateDir, approvalKey(number, pr), approval, stateLock);

/** Forgets the approval of `pr` at the start of every ready, which keeps it again only when it passes: a refusal with `retry` when it cannot drop it, or cannot read it outside `solo`; else null. */
export function dropApproval({ stateDir, stateLock }, number, pr, { solo }) {
  const read = tryRead(() => checkedEntry(stateDir, approvalKey(number, pr), stateLock));
  if (read.unread && !solo) return retry(`The approval of a merge by the session of pull request #${pr} could not be read: ${read.unread}. Call ready again.`);
  if (!read.value) return null;
  const dropped = keep(() => clearPosted(stateDir, approvalKey(number, pr), stateLock));
  return dropped.stateNotKept ? retry(`The approval of a merge by the session of pull request #${pr} could not be dropped: ${dropped.stateNotKept}. Call ready again.`) : null;
}

/** What ready does with `pr` whose gates passed on `head`: `{session: true}` once the approval is kept, `{line, sessionMerge}` for the card, `{}` when origin/main names no autoMerge. */
export function readyDecision(context, number, pr, head) {
  if (!mergedNamesAutoMerge(context.root)) return {};
  let broken;
  try {
    const main = remoteMain(context.root);
    broken = ruleRefusal(context, Number(number), pullOf(context.root, pr), main);
    if (!broken) {
      keepApproval(context, number, pr, { head, main });
      return { session: true };
    }
  } catch (error) {
    broken = { code: 'unread', reason: reasonOf(error), line: text('sessionMergeUnread') };
  }
  return { line: broken.line, sessionMerge: { code: broken.code, reason: broken.reason } };
}

function logMerged(root, number, pull) {
  let logged = false;
  logOwnerEvent(() => {
    logEvent(root, 'merged', { issue: number, pr: pull.number, auto: true });
    logged = true;
  }, `merged event of issue ${number} (PR ${pull.number})`, 'The pull request is merged all the same; the figures of the run miss it.');
  return logged;
}

const TASK_MERGE = {
  log: logMerged,
  notice: (pull) => text('mergedBySession', { url: pull.url, title: pull.title, pr: pull.number }),
  after: async () => ({}),
};

const kindOf = (pull) => (isRevertBranch(pull.branch) ? REVERT_MERGE : TASK_MERGE);

/** Labels, logs and tells the owner of the merge of `pull` the session asked, then does what follows a merge of its kind, each only once, and marks each in the approval. */
async function finishMerge(context, number, pull, approval, answer) {
  const kind = kindOf(pull);
  const done = { ...approval };
  if (!done.labelled) done.labelled = labelAutoMerged(context.root, pull.number);
  if (!done.logged) done.logged = kind.log(context.root, number, pull);
  let told = {};
  if (!done.told) {
    told = await toldOwner(context.service, kind.notice(pull));
    done.told = told.told;
  }
  const after = await kind.after(context, number, pull, done);
  const changed = Object.keys(done).some((mark) => done[mark] !== approval[mark]);
  const kept = changed ? keep(() => keepApproval(context, number, pull.number, done)) : {};
  return { ...answer, ...after, ...(done.labelled ? {} : { labelNotAdded: true }), ...(told.told === false ? told : {}), ...kept };
}

/** A pull request merged before: the merge the session asked at its head is finished, one the owner merged is left as it is. */
function mergedBefore(context, number, pull, approval) {
  const answer = { ok: true, merged: true, sha: pull.sha, before: true };
  return approval?.asked && approval.head === pull.head ? finishMerge(context, number, pull, approval, answer) : answer;
}

async function mergeApproved(context, number, pull, approval) {
  const asked = { ...approval, asked: true };
  keepApproval(context, number, pull.number, asked);
  const merged = squashMerge(context.root, pull, pull.head);
  if (merged.answered) keep(() => keepApproval(context, number, pull.number, approval));
  if (merged.headMoved) return retry(headReason(pull.number, pullOf(context.root, pull.number).head, pull.head));
  if (merged.failure) return retry(`GitHub did not merge pull request #${pull.number}: ${merged.failure}. Call merge again: it never merges twice.`);
  return finishMerge(context, number, { ...pull, sha: merged.sha }, asked, { ok: true, merged: true, sha: merged.sha });
}

const unread = (error, extra = {}) => ({ ok: false, code: 'unread', ...extra, reason: reasonOf(error) });

/** Merges the revert `pull` baseline opened, which needs no ready: only while merges are on, not paused, and it is the exact inverse of the session's own merge of issue `number`. */
async function mergeRevert(context, number, pull) {
  const failure = fetchOrigin(context.root);
  if (failure) return retry(`origin could not be fetched, so the revert of pull request #${pull.number} cannot be checked: ${failure}`);
  const main = remoteMain(context.root);
  let broken;
  try {
    broken = revertRefusal(context, number, pull, main);
  } catch (error) {
    return unread(error);
  }
  if (broken) return { ok: false, code: broken.code, reason: broken.reason };
  const checked = { head: pull.head, main };
  keepApproval(context, number, pull.number, checked);
  return mergeApproved(context, number, pull, checked);
}

/** Why the merge of the open `pull` for issue `number` is refused, its `approval` missing, for another head or another main, or a rule broken; null when it goes on. */
function mergeRefusal(context, number, pull, approval) {
  if (approval && approval.head !== pull.head) return retry(headReason(pull.number, pull.head, approval.head));
  const main = remoteMain(context.root);
  if (approval && main !== null && main !== approval.main) return retry(`main moved to ${main} while the merge was asked: rebase on origin/main, push and call ready again.`);
  let broken;
  try {
    broken = ruleRefusal(context, number, pull, main);
  } catch (error) {
    return unread(error);
  }
  if (broken) return { ok: false, code: broken.code, reason: broken.reason };
  return approval ? null : refusal(`No passed ready gate for ${pull.head} of pull request #${pull.number}: run ready ${number} ${pull.number} first.`);
}

/** The approval of a merge by the session kept at the head of the open `pull` as `{refusal}`, null in it when `merge` takes the approval now; null with none kept at this head. */
export function keptApproval(context, number, pull) {
  const approval = approvalOf(context, number, pull.number);
  return approval?.head === pull.head ? { refusal: mergeRefusal(context, number, pull, approval) } : null;
}

async function merge(context, number, pr) {
  let pull;
  try {
    pull = pullOf(context.root, pr);
  } catch (error) {
    return unread(error, { retry: true });
  }
  const approval = approvalOf(context, number, pr);
  if (pull.merged) return mergedBefore(context, number, pull, approval);
  if (!pull.open) return refusal(`Pull request #${pr} is not open.`);
  if (isRevertBranch(pull.branch)) return mergeRevert(context, number, pull);
  return mergeRefusal(context, number, pull, approval) ?? mergeApproved(context, number, pull, approval);
}

export async function mergeStep(context, args) {
  const [number, pr, ...rest] = args;
  if (!NUMBER.test(number ?? '') || !NUMBER.test(pr ?? '') || rest.length > 0) return refusal(USAGE);
  try {
    return await merge(context, Number(number), Number(pr));
  } catch (error) {
    return refusal(reasonOf(error));
  }
}
