// The plan of 500 agreed in the chat: a Russian file for whatever tasks the step names, the agreement with it, and the text its notices carried.

import { LINK, T, T1, T2, W1, W2, fileOf, judgedFile, russianText, shortFor } from '../card/support.mjs';
import { PARENT } from '../support.mjs';
import { text } from '../../../../service/texts.mjs';

/** The content of a Russian file for every task `source` names, 502 with its own text and any other with that of 501, with the owner paths `source` holds, and the texts of `more` in place of the usual ones. */
export const russianFor = (source, more = {}) => ({
  ...russianText({ plan: source.plan, tasks: {} }, more),
  tasks: Object.fromEntries(Object.entries(source.tasks).map(([number, hash]) => [number, { hash, ...(number === '502' ? { title: T2, doneWhen: W2 } : { title: T1, doneWhen: W1 }), ...(source.ownerPaths?.[number] ? { ownerPaths: source.ownerPaths[number] } : {}), ...more.tasks?.[number] }])),
  short: shortFor(Object.keys(source.tasks), more.short),
});

/** Agrees the plan of 500 in the chat through `plan`, with a Russian file made of the hashes the step names; answers the refusal when it names none. */
export async function agreeInChat(plan, more) {
  const refused = await plan(String(PARENT), '--agreed-in-chat');
  if (!refused.source) return refused;
  const given = russianFor(refused.source, more);
  return plan(String(PARENT), '--agreed-in-chat', '--ru-file', fileOf(given), '--judged', judgedFile(given));
}

/** The text the notices of an agreement carried, joined in their order, or null when a notice lacks the head that names its place. */
export function agreedShown(notices, { version = 1, tasks = 2 } = {}) {
  const parts = notices.map((notice, index) => {
    const values = { link: LINK, title: T, version, tasks, plan: '' };
    const head = notices.length === 1 ? text('planAgreedInChat', values) : text('planAgreedInChatPart', { ...values, part: index + 1, parts: notices.length });
    return notice.startsWith(head) ? notice.slice(head.length) : null;
  });
  return parts.includes(null) ? null : parts.join('');
}
