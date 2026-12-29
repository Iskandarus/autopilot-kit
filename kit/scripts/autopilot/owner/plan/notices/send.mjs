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

/** The answer of `sendInOrder` as a step gives it: `{told: true}`, or `{told: false, toldReason}`, which names the part the bot did not take unless it was the first. */
export const toldAs = ({ told, toldReason, first, missed }) => (told ? { told } : { told, toldReason: first ? toldReason : `${missed}: ${toldReason}` });

/** `{told: true}` once the bot took all the `notices`, else `{told: false, toldReason}`. */
export const tellWhole = async (service, notices) => toldAs(await sendInOrder(service, notices));
