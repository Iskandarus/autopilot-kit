// How a task as it reads now stands to the newest agreement of its plan and the refinements of it.

import { criteriaOf, namesOf, ownerPathsOf } from '../sections.mjs';

/** The task `number` as `body` reads: `{number, role, slug, hash, ownerPaths}`, a missing or malformed part undefined, malformed owner paths null. */
export function taskAsRead(number, body) {
  const { role, slug } = namesOf(number, body);
  return { number, role, slug, hash: criteriaOf(number, body).hash, ownerPaths: ownerPathsOf(number, body).entries ?? null };
}

const sameEntries = (written, agreed) => written?.length === agreed.length && written.every((entry, at) => entry === agreed[at]);

/** True when the Role, Slug and Owner paths lines of `task` are those of `agreed`. */
export const sameLines = ({ role, slug, ownerPaths = [] }, agreed) => role === agreed.role && slug === agreed.slug && sameEntries(ownerPaths, agreed.ownerPaths ?? []);

/** The newest line of the refinements that rewords task `number`, with its `change`, or null. */
export function rewordingOf({ refinements }, number) {
  const found = refinements.findLast(({ reworded }) => reworded.some((line) => line.number === number));
  return found ? { ...found.reworded.find((line) => line.number === number), change: found.change } : null;
}

/** `{ownerPaths, securityPaths, change}` of a `task` inside `agreement`, `change` only when a refinement holds its Done when, or the `reason` it is outside: notInPlan, criteriaChanged or taskChanged. */
export function standingOf(agreement, task) {
  const agreed = agreement.tasks.find(({ number }) => number === task.number);
  if (!agreed) return { reason: 'notInPlan' };
  const rewording = task.hash === agreed.hash ? null : rewordingOf(agreement, task.number);
  if (task.hash !== (rewording ?? agreed).hash) return { reason: 'criteriaChanged' };
  if (!sameLines(task, agreed)) return { reason: 'taskChanged' };
  const { ownerPaths = [], securityPaths = [] } = agreed;
  return { ownerPaths, securityPaths, ...(rewording ? { change: rewording.change } : {}) };
}
