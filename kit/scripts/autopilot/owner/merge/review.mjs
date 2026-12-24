// What the review verdicts on a pull request say about its change now: the newest verdict of the signed-in account counts, and a pass only for the head and the patch id it names.

import { issuePath, restPages, restRead } from '../../gh-rest/rest.mjs';
import { pullRead } from '../../gh-rest/pulls.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { patchIdOf } from '../../parallel/testing/verdicts.mjs';
import { git } from '../../shell.mjs';

const VERDICT = /^Review verdict: (pass|fail)\r?\nHead: ([0-9a-f]{40})\r?\nPatch: ([0-9a-f]{40})\r?\nBy: reviewer$/;
const CLAIM_LINE = /^(Review verdict: (pass|fail)|Head: .*|Patch: .*|By: .*)$/;
const DIFFERS = 'the change differs from the reviewed one: review it again';

const unreviewed = (reason, found = {}) => ({ reviewed: false, reason, ...found });
const edited = (comment) => !(Date.parse(comment.updated_at) <= Date.parse(comment.created_at));

function claimOf(comment) {
  const text = (comment.body ?? '').trim();
  const strict = VERDICT.exec(text);
  const changed = edited(comment);
  if (strict && !changed) return { verdict: strict[1], head: strict[2], patch: strict[3] };
  const onlyClaimLines = text.split(/\r?\n/).every((line) => CLAIM_LINE.test(line));
  const loose = onlyClaimLines ? /^Review verdict: (pass|fail)$/m.exec(text) : null;
  return loose || changed ? { verdict: loose?.[1] ?? null, head: null, patch: null } : null;
}

/** The newest claim of `login` as `{verdict, head, patch}`: the four fixed lines unedited, else verdict lines only or any comment edited after posting with patch null; null when there is none. */
function newestVerdict(comments, login) {
  return comments.filter((comment) => comment.user?.login === login).map(claimOf).findLast(Boolean) ?? null;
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

/** Whether the pull request's current change is reviewed: `{reviewed, verdict, reason}`, the reason set when it is not. */
export function reviewOf(root, number) {
  let login;
  try {
    ({ login } = restRead(root, 'user'));
  } catch (error) {
    return unreviewed(`the signed-in account cannot be read, so no verdict can be trusted: ${reasonOf(error)}`);
  }
  if (!login) return unreviewed('the signed-in account cannot be read, so no verdict can be trusted');
  const found = newestVerdict(restPages(root, issuePath(number, '/comments')), login);
  if (!found) return unreviewed('no review verdict on the pull request: review it');
  if (!found.patch) return unreviewed('the newest verdict names no patch: review it again', { verdict: found.verdict });
  if (found.verdict === 'fail') return unreviewed('the newest verdict is fail: fix it and review it again', { verdict: 'fail' });
  const failure = fetchOrigin(root);
  if (failure) return unreviewed(`origin could not be fetched: ${failure}`, { verdict: 'pass' });
  const { head } = pullRead(root, number);
  const current = patchIdOf(root, head);
  if (!current) return unreviewed('the patch of the change cannot be read: fetch the head', { verdict: 'pass' });
  return head === found.head || current === found.patch ? { reviewed: true, verdict: 'pass', reason: null } : unreviewed(DIFFERS, { verdict: 'pass' });
}
