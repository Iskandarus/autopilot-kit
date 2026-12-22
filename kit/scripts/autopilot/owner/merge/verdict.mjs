// The step `verdict <pr> pass|fail <head> [--ux-report <file>]`: posts the review verdict on the pull request, bound to the reviewed head and the patch id of that head, and keeps the UX report of the reviewer for that patch id.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { patchIdOf } from '../../parallel/testing/verdicts.mjs';
import { givenReport, keptAnswer, splitReport } from '../../parallel/testing/ux/given.mjs';
import { REVIEWER, keepReport } from '../../parallel/testing/ux/record.mjs';
import { fetchOrigin } from './review.mjs';

const USAGE = 'Usage: verdict <pr> pass|fail <head> [--ux-report <file>]';
const RESULTS = ['pass', 'fail'];

/** The text of a verdict comment: four fixed lines. */
export const verdictComment = ({ result, head, patch }) => `Review verdict: ${result}\nHead: ${head}\nPatch: ${patch}\nBy: reviewer`;

export async function verdictStep(context, args) {
  const { file, rest: [number, result, head, ...rest] = [], refusal: badOption } = splitReport(args);
  if (badOption) return { ok: false, reason: badOption };
  if (!/^[1-9]\d*$/.test(number ?? '') || !RESULTS.includes(result) || !/^[0-9a-f]{40}$/.test(head ?? '') || rest.length > 0) return { ok: false, reason: USAGE };
  const failure = fetchOrigin(context.root);
  if (failure) return { ok: false, reason: `origin could not be fetched, so the patch of ${head} cannot be taken: ${failure}` };
  const patch = patchIdOf(context.root, head);
  if (!patch) return { ok: false, reason: `The change of pull request ${number} at ${head} has no patch id: fetch the head, or the diff against origin/main is empty.` };
  const { report, refusal } = file === null ? {} : givenReport(context.root, file, { result, head, patchId: patch });
  if (refusal) return { ok: false, reason: refusal };
  if (report) keepReport(context.root, REVIEWER, report);
  try {
    restWrite(context.root, 'POST', issuePath(number, '/comments'), { body: verdictComment({ result, head, patch }) });
    return { ok: true, head, patch, ...(report ? keptAnswer(REVIEWER, report) : {}) };
  } catch (error) {
    return { ok: false, reason: `${reasonOf(error)}${report ? ' The UX report is kept, the verdict is not posted: call verdict again.' : ''}` };
  }
}
