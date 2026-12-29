// Whether a task is inside the newest agreed version of its feature plan, and when it is not, why by a code: noPlan, notInPlan, planChanged, criteriaChanged or taskChanged.

import { issuePath, restPages } from '../../gh-rest/rest.mjs';
import { familyOf, isOwnRepository } from '../../parallel/links/children.mjs';
import { agreementsOf } from './record.mjs';
import { refinedAgreementOf } from './refined/record.mjs';
import { agreedIn, refinementOf, standingOf, taskAsRead } from './refined/standing.mjs';
import { planOf } from './sections.mjs';
import { issueOf } from './snapshot.mjs';

const outside = (reason, plan = null, version = null) => ({ ok: true, inPlan: false, reason, ...(plan === null ? {} : { plan }), ...(version === null ? {} : { version }) });

/** The parent a task was last unlinked from in this repository, or null. */
function formerParent(root, number) {
  const removed = restPages(root, issuePath(number, '/timeline')).filter((event) => event.event === 'parent_issue_removed').at(-1)?.parent_issue;
  if (!removed?.number) return null;
  return isOwnRepository(removed.repository?.full_name ?? null) ? removed.number : null;
}

function unlinked(root, number) {
  const parent = formerParent(root, number);
  if (parent === null) return outside('noPlan');
  const newest = agreementsOf(root, parent).at(-1);
  return newest ? outside('notInPlan', parent, newest.version) : outside('noPlan');
}

function checked(root, number, parent, agreement) {
  const { version, by } = agreement;
  if (!agreedIn(agreement, number) && !refinementOf(agreement, number)) return outside('notInPlan', parent, version);
  if (planOf(parent, issueOf(root, parent).body).hash !== agreement.plan) return outside('planChanged', parent, version);
  const readTask = (each) => taskAsRead(each, issueOf(root, each).body);
  const { reason, change, ownerPaths, securityPaths } = standingOf(agreement, readTask(number), readTask);
  if (reason) return outside(reason, parent, version);
  return { ok: true, inPlan: true, plan: parent, version, by, ...(change ? { change } : {}), ...(ownerPaths.length > 0 ? { ownerPaths } : {}), ...(securityPaths.length > 0 ? { securityPaths } : {}) };
}

/** The answer of `plan --task N`, with the `change` of the refinement that holds its Done when or split it out, if one does, `ownerPaths` when the plan was agreed with some for the task, and `securityPaths` when the owner was shown some of them as such. */
export function taskInPlan(root, number) {
  const { parent } = familyOf(root, number);
  if (!parent) return unlinked(root, number);
  if (!isOwnRepository(parent.repository)) return outside('noPlan');
  const agreement = refinedAgreementOf(root, parent.number);
  return agreement ? checked(root, number, parent.number, agreement) : outside('noPlan');
}
