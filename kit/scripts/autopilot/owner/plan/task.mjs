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

/** What `taskInPlan` reads, each asked of GitHub anew: the parent of a task as `{number, repository}` and the one it was unlinked from, the newest agreement of a parent and the body of an issue. */
const readsOf = (root) => ({
  parentOf: (number) => familyOf(root, number).parent,
  formerParentOf: (number) => formerParent(root, number),
  agreementOf: (parent) => refinedAgreementOf(root, parent),
  bodyOf: (number) => issueOf(root, number).body,
});

function unlinked(root, number, reads) {
  const parent = reads.formerParentOf(number);
  if (parent === null) return outside('noPlan');
  const newest = agreementsOf(root, parent).at(-1);
  return newest ? outside('notInPlan', parent, newest.version) : outside('noPlan');
}

function checked(number, parent, agreement, reads) {
  const { version, by } = agreement;
  if (!agreedIn(agreement, number) && !refinementOf(agreement, number)) return outside('notInPlan', parent, version);
  if (planOf(parent, reads.bodyOf(parent)).hash !== agreement.plan) return outside('planChanged', parent, version);
  const readTask = (each) => taskAsRead(each, reads.bodyOf(each));
  const { reason, change, ownerPaths, securityPaths } = standingOf(agreement, readTask(number), readTask);
  if (reason) return outside(reason, parent, version);
  return { ok: true, inPlan: true, plan: parent, version, by, ...(change ? { change } : {}), ...(ownerPaths.length > 0 ? { ownerPaths } : {}), ...(securityPaths.length > 0 ? { securityPaths } : {}) };
}

/** The answer of `plan --task N`, with the `change` of the refinement that holds its Done when or split it out, if one does, `ownerPaths` when the plan was agreed with some for the task, and `securityPaths` when the owner was shown some of them as such; `reads` are those of `readsOf` unless a caller shares its own. */
export function taskInPlan(root, number, reads = readsOf(root)) {
  const parent = reads.parentOf(number);
  if (!parent) return unlinked(root, number, reads);
  if (!isOwnRepository(parent.repository)) return outside('noPlan');
  const agreement = reads.agreementOf(parent.number);
  return agreement ? checked(number, parent.number, agreement, reads) : outside('noPlan');
}
