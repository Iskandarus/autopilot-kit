// What the review verdicts on a pull request say about its change now: the newest verdict of the signed-in account counts, and a pass only for the head or the patch id it names; one marked as the Lead's counts where the caller takes it.

import { once } from '../../gh-rest/once.mjs';
import { issuePath, restPages, restRead } from '../../gh-rest/rest.mjs';
import { pullRead } from '../../gh-rest/pulls.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { patchIdOf } from '../../parallel/testing/verdicts.mjs';
import { git } from '../../shell.mjs';
import { changeOf } from '../../task-diff/change.mjs';
import { reviewRequired } from './setting.mjs';

const VERDICT = /^Review verdict: (pass|fail)\r?\nHead: ([0-9a-f]{40})\r?\nPatch: ([0-9a-f]{40})\r?\nBy: (reviewer|lead)$/;
const CLAIM_LINE = /^(Review verdict: (pass|fail)|Head: .*|Patch: .*|By: .*)$/;
const DIFFERS = 'the change differs from the reviewed one: review it again';
const LEADS = "the newest pass is the Lead's, and this change needs the reviewer";

export const LEAD = 'lead';
export const REVIEWER = 'reviewer';

const unreviewed = (reason, found = {}) => ({ reviewed: false, reason, ...found });
const unread = (reason, found = {}) => unreviewed(reason, { ...found, unread: true });
const edited = (comment) => !(Date.parse(comment.updated_at) <= Date.parse(comment.created_at));

function claimOf(comment, marks) {
  const text = (comment.body ?? '').trim();
  const strict = VERDICT.exec(text);
  const changed = edited(comment);
  if (strict && !changed && marks.includes(strict[4])) return { verdict: strict[1], head: strict[2], patch: strict[3], by: strict[4], at: comment.created_at };
  const onlyClaimLines = text.split(/\r?\n/).every((line) => CLAIM_LINE.test(line));
  const loose = onlyClaimLines ? /^Review verdict: (pass|fail)$/m.exec(text) : null;
  return loose || changed ? { verdict: loose?.[1] ?? null, head: null, patch: null } : null;
}

/** The newest claim of `login` as `{verdict, head, patch, by, at}`: the four fixed lines unedited with one of `marks` as who gave it, else verdict lines only or any comment edited after posting with patch null; null when there is none. */
function newestVerdict(comments, login, marks) {
  return comments.filter((comment) => comment.user?.login === login).map((comment) => claimOf(comment, marks)).findLast(Boolean) ?? null;
}

/** Fetches origin so refs/remotes/origin/main is current; the first line of the error when it fails, else null. */
export function fetchOrigin(root) {
  try {
    git(['fetch', 'origin'], root);
    return null;
  } catch (error) {
    return reasonOf(error);
  }
}

const readLogin = (root) => restRead(root, 'user').login;

/** The reads every review shares, the signed-in `login` and the `fetch` of origin, each made once however many reviews are read. */
export const sharedReads = (root) => ({ login: once(() => readLogin(root)), fetch: once(() => fetchOrigin(root)) });

function isEmptyChange(root, head) {
  try {
    return changeOf(root, head).length === 0;
  } catch {
    return false;
  }
}

/** Whether the pull request's change is reviewed, at `at` or the head GitHub shows: `{reviewed, verdict, reason}`, the reason set when it is not, with `unread` when that could not be read and the `patch` and the time `at` of a fail as `failed`; a pass of the Lead counts only when `leadMay()`, given by a caller that requires the review and asked once origin is fetched, says so. The signed-in account and the fetch of origin come from `reads` when a caller shares them. */
export function reviewOf(root, number, { at = null, leadMay = null, reads = null } = {}) {
  let login;
  try {
    login = reads ? reads.login() : readLogin(root);
  } catch (error) {
    return unread(`the signed-in account cannot be read, so no verdict can be trusted: ${reasonOf(error)}`);
  }
  if (!login) return unread('the signed-in account cannot be read, so no verdict can be trusted');
  const found = newestVerdict(restPages(root, issuePath(number, '/comments')), login, leadMay || reviewRequired(root) ? [REVIEWER, LEAD] : [REVIEWER]);
  if (!found) return unreviewed('no review verdict on the pull request: review it');
  if (!found.patch) return unreviewed('the newest verdict names no patch: review it again', { verdict: found.verdict });
  if (found.verdict === 'fail') return unreviewed('the newest verdict is fail: fix it and review it again', { verdict: 'fail', failed: { patch: found.patch, at: found.at } });
  const failure = reads ? reads.fetch() : fetchOrigin(root);
  if (failure) return unread(`origin could not be fetched: ${failure}`, { verdict: 'pass' });
  const head = at ?? pullRead(root, number).head;
  const current = patchIdOf(root, head);
  if (!current) return (isEmptyChange(root, head) ? unreviewed : unread)('the patch of the change cannot be read: fetch the head', { verdict: 'pass' });
  if (head !== found.head && current !== found.patch) return unreviewed(DIFFERS, { verdict: 'pass' });
  if (found.by === LEAD && !leadMay?.()) return unreviewed(LEADS, { verdict: 'pass' });
  return { reviewed: true, verdict: 'pass', reason: null };
}
