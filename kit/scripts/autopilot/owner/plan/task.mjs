// Whether a task is inside the newest agreed version of its feature plan, and when it is not, why by a code: noPlan, notInPlan, planChanged, criteriaChanged or taskChanged.

import { issuePath, restPages } from '../../gh-rest/rest.mjs';
import { familyOf, isOwnRepository } from '../../parallel/links/children.mjs';
import { agreementsOf } from './record.mjs';
import { criteriaOf, namesOf, ownerPathsOf, planOf } from './sections.mjs';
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

const sameEntries = (written, agreed) => written.entries?.length === agreed.length && written.entries.every((entry, at) => entry === agreed[at]);

function checked(root, number, parent, newest) {
  const agreed = newest.tasks.find((task) => task.number === number);
  if (!agreed) return outside('notInPlan', parent, newest.version);
  if (planOf(parent, issueOf(root, parent).body).hash !== newest.plan) return outside('planChanged', parent, newest.version);
  const body = issueOf(root, number).body;
  if (criteriaOf(number, body).hash !== agreed.hash) return outside('criteriaChanged', parent, newest.version);
  const names = namesOf(number, body);
  const { ownerPaths = [], securityPaths } = agreed;
  if (names.role !== agreed.role || names.slug !== agreed.slug || !sameEntries(ownerPathsOf(number, body), ownerPaths)) return outside('taskChanged', parent, newest.version);
  return { ok: true, inPlan: true, plan: parent, version: newest.version, by: newest.by, ...(ownerPaths.length > 0 ? { ownerPaths } : {}), ...(securityPaths ? { securityPaths } : {}) };
}

/** The answer of `plan --task N`, with `ownerPaths` when the plan was agreed with some for the task, and `securityPaths` when the owner was shown some of them as such. */
export function taskInPlan(root, number) {
  const { parent } = familyOf(root, number);
  if (!parent) return unlinked(root, number);
  if (!isOwnRepository(parent.repository)) return outside('noPlan');
  const newest = agreementsOf(root, parent.number).at(-1);
  return newest ? checked(root, number, parent.number, newest) : outside('noPlan');
}
