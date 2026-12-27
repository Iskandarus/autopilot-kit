// The step `verdict <pr> pass|fail <head> [--by lead] [--ux-report <file>]`: posts the review verdict on the pull request, bound to the reviewed head and the patch id of that head, marked as the Lead's where flow.review is on and it says so, and keeps the UX report of the reviewer for that patch id.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { patchIdOf } from '../../parallel/testing/verdicts.mjs';
import { keptAnswer, splitReport, takeReport } from '../../parallel/testing/ux/given.mjs';
import { REVIEWER } from '../../parallel/testing/ux/record.mjs';
import { LEAD, fetchOrigin } from './review.mjs';
import { reviewRequired } from './setting.mjs';

const USAGE = 'Usage: verdict <pr> pass|fail <head> [--ux-report <file>]';
const USAGE_BY = 'Usage: verdict <pr> pass|fail <head> [--by lead | --ux-report <file>]';
const RESULTS = ['pass', 'fail'];

/** The text of a verdict comment: four fixed lines. */
export const verdictComment = ({ result, head, patch, by = REVIEWER }) => `Review verdict: ${result}\nHead: ${head}\nPatch: ${patch}\nBy: ${by}`;

/** Takes `--by lead` out of `words` where it may stand: with `flow.review` on and beside no UX report, which is the reviewer's. */
function splitBy(words, { byLead }) {
  const at = words.indexOf('--by');
  return byLead && at >= 0 && words[at + 1] === LEAD ? { by: LEAD, rest: words.toSpliced(at, 2) } : { by: REVIEWER, rest: words };
}

export async function verdictStep(context, args) {
  const { file, rest: words, refusal: badOption } = splitReport(args);
  if (badOption) return { ok: false, reason: badOption };
  const marked = reviewRequired(context.root);
  const { by, rest: [number, result, head, ...rest] } = splitBy(words, { byLead: marked && file === null });
  if (!/^[1-9]\d*$/.test(number ?? '') || !RESULTS.includes(result) || !/^[0-9a-f]{40}$/.test(head ?? '') || rest.length > 0) return { ok: false, reason: marked ? USAGE_BY : USAGE };
  const failure = fetchOrigin(context.root);
  if (failure) return { ok: false, reason: `origin could not be fetched, so the patch of ${head} cannot be taken: ${failure}` };
  const patch = patchIdOf(context.root, head);
  if (!patch) return { ok: false, reason: `The change of pull request ${number} at ${head} has no patch id: fetch the head, or the diff against origin/main is empty.` };
  const { report, refusal } = file === null ? {} : takeReport(context.root, REVIEWER, file, { result, head, patchId: patch });
  if (refusal) return { ok: false, reason: refusal };
  try {
    restWrite(context.root, 'POST', issuePath(number, '/comments'), { body: verdictComment({ result, head, patch, by }) });
    return { ok: true, head, patch, ...(report ? keptAnswer(REVIEWER, report) : {}) };
  } catch (error) {
    return { ok: false, reason: `${reasonOf(error)}${report ? ' The UX report is kept, the verdict is not posted: call verdict again.' : ''}` };
  }
}
