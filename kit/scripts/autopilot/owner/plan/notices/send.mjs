// The notices of a plan on their way to the bot, one after another up to the first it does not take.

import { toldOwner } from '../../../service/api.mjs';

const partName = (index, parts) => (parts === 1 ? "The plan's text" : `Part ${index + 1} of ${parts} of the plan's text`);

/** Sends the `notices` in order: `{told: true}`, or at the first the bot did not take `{told: false, toldReason, first, missed}`, `first` when none came before it and `missed` which one it was. */
export async function sendInOrder(service, notices) {
  for (const [index, notice] of notices.entries()) {
    const { told, toldReason } = await toldOwner(service, notice);
    if (!told) return { told, toldReason, first: index === 0, missed: `${partName(index, notices.length)} did not reach the bot` };
  }
  return { told: true };
}

/** `{told: true}` once the bot took all the `notices`, else `{told: false, toldReason}`, which names the part it did not take when an earlier one came through. */
export async function tellWhole(service, notices) {
  const { told, toldReason, first, missed } = await sendInOrder(service, notices);
  return told ? { told } : { told, toldReason: first ? toldReason : `${missed}: ${toldReason}` };
}
