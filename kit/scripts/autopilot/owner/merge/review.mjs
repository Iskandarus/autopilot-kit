// What the review verdicts on a pull request say about its change now: the newest verdict of the signed-in account counts, and a pass only for the patch id it names.

import { issuePath, restPages, restRead } from '../../gh-rest/rest.mjs';
import { pullRead } from '../../gh-rest/pulls.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { patchIdOf } from '../../parallel/testing/verdicts.mjs';
import { git } from '../../shell.mjs';

const VERDICT = /^Review verdict: (pass|fail)\r?\nHead: ([0-9a-f]{40})\r?\nPatch: ([0-9a-f]{40})\r?\nBy: reviewer$/;
const CLAIM_LINE = /^(Review verdict: (pass|fail)|Head: .*|Patch: .*|By: .*)$/;
const DIFFERS = 'the change differs from the reviewed one: review it again';

const unreviewed = (reason, found = {}) => ({ reviewed: false, reason, ...found });
const edited = (comment) => Date.parse(comment.updated_at) > Date.parse(comment.created_at);

function claimOf(comment) {
  const text = (comment.body ?? '').trim();
  const lines = text.split(/\r?\n/);
  const strict = VERDICT.exec(text);
  if (strict && !edited(comment)) return { verdict: strict[1], head: strict[2], patch: strict[3] };
  const loose = lines.every((line) => CLAIM_LINE.test(line)) ? /^Review verdict: (pass|fail)$/m.exec(text) : null;
  return loose ? { verdict: loose[1], head: null, patch: null } : null;
}

/** The newest verdict of `login` as `{verdict, head, patch}`, patch null when the comment is edited or not the four fixed lines; null when there is none. */
export function newestVerdict(comments, login) {
  const own = comments.filter((comment) => comment.user?.login === login);
  return own.map(claimOf).findLast(Boolean) ?? null;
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
  const current = patchIdOf(root, pullRead(root, number).head);
  if (!current) return unreviewed('the patch of the change cannot be read: fetch the head', { verdict: 'pass' });
  return current === found.patch ? { reviewed: true, verdict: 'pass', reason: null } : unreviewed(DIFFERS, { verdict: 'pass' });
}
