// How strong an agent is started: its tier with the model and the effort the runtime gives that tier.

import { config } from '../../config/active.mjs';
import { fetchOrigin } from '../../owner/merge/review.mjs';
import { reviewerOf } from '../../owner/review/who.mjs';
import { pathsOf } from '../../parallel/rows/action/files.mjs';
import { REVIEWER, TEST_DESIGNER } from '../../parallel/rows/action/names.mjs';
import { runtime } from '../../runtime/active.mjs';
import { taskTier } from '../../runtime/tiers.mjs';

export const FIXER = 'fixer';

const WITHOUT_REVIEWER = 'main';

function reviewersTier(root, head) {
  const failure = fetchOrigin(root);
  if (failure) return { reason: `origin could not be fetched, so the tier of the reviewer cannot be told: ${failure}` };
  return { tier: reviewerOf(root, head).tier ?? WITHOUT_REVIEWER };
}

function tierOf(root, { role, body, head }) {
  if (role === FIXER) return { tier: 'light' };
  if (role === REVIEWER) return reviewersTier(root, head);
  const { roles, securityPaths } = config();
  const files = pathsOf(body) ?? [];
  return { tier: role === TEST_DESIGNER ? taskTier({ files, securityPaths }) : taskTier({ body, role: roles[role], files, securityPaths }) };
}

/** `{tier, model, effort}` of the agent, or the `reason` its tier cannot be told. */
export function strengthOf(root, task) {
  const { tier, reason } = tierOf(root, task);
  return reason ? { reason } : { tier, ...runtime().tiers[tier] };
}
