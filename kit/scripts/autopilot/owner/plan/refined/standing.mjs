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

const lineOf = ({ reworded, split }, number) => [...reworded, ...split].find((line) => line.number === number);

/** The newest line of the refinements that names task `number`, reworded or split out, with its `change`, or null. */
export function refinementOf({ refinements }, number) {
  const found = refinements.findLast((record) => lineOf(record, number));
  return found ? { ...lineOf(found, number), change: found.change } : null;
}

/** The newest line of each task the refinements ever split out of task `from`, whatever became of the task since. */
export const partsOf = ({ refinements }, from) => [...new Map(refinements.flatMap(({ split }) => split).filter((line) => line.from === from).map((line) => [line.number, line])).values()];

/** True when task `number` was split out and the newest refinement of its source names it too, so that it was not dropped since. */
export function isHeldPart(agreement, number) {
  const line = refinementOf(agreement, number);
  return line?.from !== undefined && line.change === refinementOf(agreement, line.from).change;
}

export const agreedIn = (agreement, number) => agreement.tasks.find((task) => task.number === number);

function agreedStanding(agreement, agreed, task) {
  const refined = task.hash === agreed.hash ? null : refinementOf(agreement, task.number);
  if (task.hash !== (refined ?? agreed).hash) return { reason: 'criteriaChanged' };
  if (!sameLines(task, agreed)) return { reason: 'taskChanged' };
  const { ownerPaths = [], securityPaths = [] } = agreed;
  return { ownerPaths, securityPaths, ...(refined ? { change: refined.change } : {}) };
}

/** A task split out stands only beside its source as the same refinement holds it, with the security paths the owner was shown for that source. */
function splitStanding(agreement, task, readTask) {
  const split = refinementOf(agreement, task.number);
  if (!split) return { reason: 'notInPlan' };
  const source = agreedStanding(agreement, agreedIn(agreement, split.from), readTask(split.from));
  if (source.change !== split.change) return { reason: 'notInPlan' };
  if (task.hash !== split.hash) return { reason: 'criteriaChanged' };
  if (!sameLines(task, split)) return { reason: 'taskChanged' };
  const { ownerPaths = [], change } = split;
  return { ownerPaths, securityPaths: source.securityPaths.filter((entry) => ownerPaths.includes(entry)), change };
}

/** `{ownerPaths, securityPaths, change}` of a `task` inside `agreement`, `change` only when a refinement holds it, or the `reason` it is outside: notInPlan, criteriaChanged or taskChanged; `readTask(number)` gives another task as it reads now. */
export function standingOf(agreement, task, readTask) {
  const agreed = agreedIn(agreement, task.number);
  return agreed ? agreedStanding(agreement, agreed, task) : splitStanding(agreement, task, readTask);
}

/** True when `task` reads as the newest line of the refinements that names it, or as it was agreed without one. */
export function isAsRecorded(agreement, task) {
  const agreed = agreedIn(agreement, task.number);
  const recorded = refinementOf(agreement, task.number) ?? agreed;
  return recorded !== undefined && task.hash === recorded.hash && sameLines(task, agreed ?? recorded);
}
