// The step `verdict <pr> pass|fail`: posts the review verdict on the pull request, bound to the head and the patch id of the change it reviewed.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { pullRead } from '../../gh-rest/pulls.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { patchIdOf } from '../../parallel/testing/verdicts.mjs';

const USAGE = 'Usage: verdict <pr> pass|fail';
const RESULTS = ['pass', 'fail'];
const REVIEWER = 'reviewer';

/** The text of a verdict comment: four fixed lines. */
export const verdictComment = ({ result, head, patch, by = REVIEWER }) => `Review verdict: ${result}\nHead: ${head}\nPatch: ${patch}\nBy: ${by}`;

export async function verdictStep(context, args) {
  const [number, result, ...rest] = args;
  if (!/^[1-9]\d*$/.test(number ?? '') || !RESULTS.includes(result) || rest.length > 0) return { ok: false, reason: USAGE };
  try {
    const { head } = pullRead(context.root, number);
    const patch = patchIdOf(context.root, head);
    if (!patch) return { ok: false, reason: `The change of pull request ${number} at ${head} has no patch id: fetch the head, or the diff against origin/main is empty.` };
    restWrite(context.root, 'POST', issuePath(number, '/comments'), { body: verdictComment({ result, head, patch }) });
    return { ok: true, head, patch };
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}
