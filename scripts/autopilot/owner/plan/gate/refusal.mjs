// Whether `begin` refuses a task for its plan, the one decision `begin` and the rows of `next` go by, and why in words.

import { taskInPlan } from '../task.mjs';
import { isBegun } from './begun.mjs';

const REASONS = {
  noPlan: ({ number }) => `Issue ${number} is in no plan the owner agreed, so it was not begun and nothing changed. Put it under a parent with a Plan section and send that with plan <parent> --propose: it begins once the owner agrees.`,
  notInPlan: ({ number, plan, version }) => `Issue ${number} is not in version ${version} of plan ${plan}, the newest the owner agreed, so it was not begun and nothing changed. Send plan ${plan} --propose again, or put the issue into another plan.`,
  planChanged: ({ number, plan, version }) => `The Plan of issue ${plan} changed after version ${version} was agreed, so issue ${number} was not begun and nothing changed. Put the agreed text back, or send plan ${plan} --propose again.`,
  criteriaChanged: ({ number, plan, version }) => `The Done when of issue ${number} changed after version ${version} of plan ${plan} was agreed, so it was not begun and nothing changed. Record a more exact wording with plan ${plan} --refined, put the agreed text back, or send plan ${plan} --propose again.`,
  taskChanged: ({ number, plan, version }) => `The Role, Slug or Owner paths line of issue ${number} changed after version ${version} of plan ${plan} was agreed, so it was not begun and nothing changed. Put the agreed line back, or send plan ${plan} --propose again.`,
};

const IN_SHORT = {
  noPlan: () => 'it is in no plan the owner agreed',
  notInPlan: ({ plan, version }) => `it is not in version ${version} of plan ${plan}, the newest the owner agreed`,
  planChanged: ({ plan, version }) => `the Plan of ${plan} changed after version ${version} was agreed`,
  criteriaChanged: ({ plan, version }) => `its Done when changed after version ${version} of plan ${plan} was agreed`,
  taskChanged: ({ plan, version }) => `its Role, Slug or Owner paths line changed after version ${version} of plan ${plan} was agreed`,
};

/** `{code, plan, version}` of a task outside the newest agreed version by the answer of `taskInPlan`, the last two where it names them; null for a task inside it. */
function unplannedOf({ inPlan, reason: code, plan, version }) {
  if (inPlan) return null;
  return { code, ...(plan === undefined ? {} : { plan }), ...(version === undefined ? {} : { version }) };
}

/** Why issue `number` with `labels` is not begun on `branch`, as `{code, plan, version}`; null when its work was begun before or it is in a plan the owner agreed; throws when that cannot be read. A caller with many issues gives the `reads` of `taskInPlan` and the `refs` of `isBegun` it shares. */
export function refusedByPlan(root, number, { branch, labels }, { reads, refs } = {}) {
  return isBegun(root, { branch, labels }, refs) ? null : unplannedOf(taskInPlan(root, number, reads));
}

/** The reason issue `number` is not begun, by what `refusedByPlan` answers for it. */
export const unplannedReason = (number, { code, plan, version }) => REASONS[code]({ number, plan, version });

/** The same reason in one clause that says nothing of what to do. */
export const unplannedInShort = ({ code, plan, version }) => IN_SHORT[code]({ plan, version });
