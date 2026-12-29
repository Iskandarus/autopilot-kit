// Why a task outside every agreed plan is not begun, from the answer of `plan --task`.

const REASONS = {
  noPlan: ({ number }) => `Issue ${number} is in no plan the owner agreed, so it was not begun and nothing changed. Put it under a parent with a Plan section and send that with plan <parent> --propose: it begins once the owner agrees.`,
  notInPlan: ({ number, plan, version }) => `Issue ${number} is not in version ${version} of plan ${plan}, the newest the owner agreed, so it was not begun and nothing changed. Send plan ${plan} --propose again, or put the issue into another plan.`,
  planChanged: ({ number, plan, version }) => `The Plan of issue ${plan} changed after version ${version} was agreed, so issue ${number} was not begun and nothing changed. Put the agreed text back, or send plan ${plan} --propose again.`,
  criteriaChanged: ({ number, plan, version }) => `The Done when of issue ${number} changed after version ${version} of plan ${plan} was agreed, so it was not begun and nothing changed. Record a more exact wording with plan ${plan} --refined, put the agreed text back, or send plan ${plan} --propose again.`,
  taskChanged: ({ number, plan, version }) => `The Role, Slug or Owner paths line of issue ${number} changed after version ${version} of plan ${plan} was agreed, so it was not begun and nothing changed. Put the agreed line back, or send plan ${plan} --propose again.`,
};

/** `{code, plan, version}` of a task outside the newest agreed version by the answer of `taskInPlan`, the last two where it names them; null for a task inside it. */
export function unplannedOf({ inPlan, reason: code, plan, version }) {
  if (inPlan) return null;
  return { code, ...(plan === undefined ? {} : { plan }), ...(version === undefined ? {} : { version }) };
}

/** The reason issue `number` is not begun, by what `unplannedOf` answers for it. */
export const unplannedReason = (number, { code, plan, version }) => REASONS[code]({ number, plan, version });
