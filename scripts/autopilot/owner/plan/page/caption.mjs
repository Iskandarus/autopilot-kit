// The caption under the page of a plan, plain text within the limit of Telegram: what the plan is, its lead, the tasks with security paths and where the details are.

import { text } from '../../../service/texts.mjs';
import { markedLines, oneLine } from '../russian.mjs';

const CAPTION_LIMIT = 1024;

const plain = (value) => value.replaceAll('`', '');

/** The longest start of `lead` that ends at the end of a word and `fits` with `...` after it, or an empty text when none does. */
function cutLead(lead, fits) {
  const starts = [...lead.matchAll(/(?<=[^ ])(?= )/g)].map(({ index }) => `${lead.slice(0, index)}...`);
  return starts.findLast(fits) ?? '';
}

/** `{caption}` of the plan `russian`, agreed as `version` or still to agree when that is null, or the `reason` it has no room for the tasks with security paths. */
export function captionOf(russian, version) {
  const { number, title, tasks, given } = russian;
  const values = { plan: number, title, tasks: tasks.length };
  const head = version === null ? text('planPageProposed', values) : text('planPageAgreedInChat', { ...values, version });
  const captionWith = (lead) => [plain(head), ...(lead === '' ? [] : [lead]), ...markedLines(russian).security, text(version === null ? 'planPageOpenCard' : 'planPageOpen')].join('\n\n');
  const fits = (lead) => captionWith(lead).length <= CAPTION_LIMIT;
  if (!fits('')) return { reason: `The caption of plan ${number} has no room for all its tasks with security paths, so nothing was sent: split the plan.` };
  const lead = plain(oneLine(given.short.lead));
  return { caption: captionWith(fits(lead) ? lead : cutLead(lead, fits)) };
}
