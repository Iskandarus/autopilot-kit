// The step `merge <issue> <pr>`: the session squash-merges a pull request of a plan the owner agreed, only at the head ready approved for it and while every rule still holds, and what ready keeps or drops for it.

import { reasonOf } from '../../issues/args.mjs';
import { logEvent, logOwnerEvent } from '../../run/events.mjs';
import { toldOwner } from '../../service/api.mjs';
import { checkedEntry, clearPosted, keep, markChecked, tryRead } from '../../service/state.mjs';
import { text } from '../../service/texts.mjs';
import { labelAutoMerged, pullOf, squashMerge } from './github.mjs';
import { ruleRefusal } from './rules.mjs';
import { mergedNamesAutoMerge, remoteMain } from './setting.mjs';

const USAGE = 'Usage: merge <issue> <pr>';
const NUMBER = /^[1-9]\d{0,8}$/;

const refusal = (reason) => ({ ok: false, reason });
const retry = (reason) => ({ ok: false, retry: true, reason });

const approvalKey = (number, pr) => `merge ${number} ${pr}`;

const headReason = (pr, now, checked) => `The head of pull request #${pr} is ${now} now, not the checked ${checked}: call ready again.`;

/** The head and main ready approved the merge of `pr` by the session at, or null. */
const approvalOf = ({ stateDir, stateLock }, number, pr) => checkedEntry(stateDir, approvalKey(number, pr), stateLock);

/** Forgets the approval of `pr` at the start of every ready, which keeps it again only when it passes: a refusal with `retry` when it cannot, else null. */
export function dropApproval({ stateDir, stateLock }, number, pr) {
  const approval = tryRead(() => checkedEntry(stateDir, approvalKey(number, pr), stateLock)).value ?? null;
  if (!approval) return null;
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
      markChecked(context.stateDir, approvalKey(number, pr), { head, main }, context.stateLock);
      return { session: true };
    }
  } catch (error) {
    broken = { code: 'unread', reason: reasonOf(error), line: text('sessionMergeUnread') };
  }
  return { line: broken.line, sessionMerge: { code: broken.code, reason: broken.reason } };
}

async function mergeApproved(context, number, pull) {
  const { root } = context;
  const merged = squashMerge(root, pull, pull.head);
  if (merged.headMoved) return retry(headReason(pull.number, pullOf(root, pull.number).head, pull.head));
  if (merged.failure) return retry(`GitHub did not merge pull request #${pull.number}: ${merged.failure}. Call merge again: it never merges twice.`);
  const labelled = labelAutoMerged(root, pull.number);
  logOwnerEvent(() => logEvent(root, 'merged', { issue: number, pr: pull.number, auto: true }), `merged event of issue ${number} (PR ${pull.number})`, 'The pull request is merged all the same; the figures of the run miss it.');
  const told = await toldOwner(context.service, text('mergedBySession', { url: pull.url, title: pull.title, pr: pull.number }));
  return { ok: true, merged: true, sha: merged.sha, ...(labelled ? {} : { labelNotAdded: true }), ...(told.told ? {} : told) };
}

const unread = (error, extra = {}) => ({ ok: false, code: 'unread', ...extra, reason: reasonOf(error) });

async function merge(context, number, pr) {
  let pull;
  try {
    pull = pullOf(context.root, pr);
  } catch (error) {
    return unread(error, { retry: true });
  }
  if (pull.merged) return { ok: true, merged: true, sha: pull.sha, before: true };
  if (!pull.open) return refusal(`Pull request #${pr} is not open.`);
  const approval = approvalOf(context, number, pr);
  if (approval && approval.head !== pull.head) return retry(headReason(pr, pull.head, approval.head));
  const main = remoteMain(context.root);
  if (approval && main !== null && main !== approval.main) return retry(`main moved to ${main} while the merge was asked: rebase on origin/main, push and call ready again.`);
  let broken;
  try {
    broken = ruleRefusal(context, number, pull, main);
  } catch (error) {
    return unread(error);
  }
  if (broken) return { ok: false, code: broken.code, reason: broken.reason };
  if (!approval) return refusal(`No passed ready gate for ${pull.head} of pull request #${pr}: run ready ${number} ${pr} first.`);
  return mergeApproved(context, number, pull);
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
