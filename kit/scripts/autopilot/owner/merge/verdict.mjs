// The step `verdict <pr> pass|fail <head>`: posts the review verdict on the pull request, bound to the reviewed head and the patch id of that head.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { patchIdOf } from '../../parallel/testing/verdicts.mjs';
import { fetchOrigin } from './review.mjs';

const USAGE = 'Usage: verdict <pr> pass|fail <head>';
const RESULTS = ['pass', 'fail'];

/** The text of a verdict comment: four fixed lines. */
export const verdictComment = ({ result, head, patch }) => `Review verdict: ${result}\nHead: ${head}\nPatch: ${patch}\nBy: reviewer`;

export async function verdictStep(context, args) {
  const [number, result, head, ...rest] = args;
  if (!/^[1-9]\d*$/.test(number ?? '') || !RESULTS.includes(result) || !/^[0-9a-f]{40}$/.test(head ?? '') || rest.length > 0) return { ok: false, reason: USAGE };
  const failure = fetchOrigin(context.root);
  if (failure) return { ok: false, reason: `origin could not be fetched, so the patch of ${head} cannot be taken: ${failure}` };
  const patch = patchIdOf(context.root, head);
  if (!patch) return { ok: false, reason: `The change of pull request ${number} at ${head} has no patch id: fetch the head, or the diff against origin/main is empty.` };
  try {
    restWrite(context.root, 'POST', issuePath(number, '/comments'), { body: verdictComment({ result, head, patch }) });
    return { ok: true, head, patch };
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}
