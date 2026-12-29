// The Russian text of a refinement for the bot: the file of `--ru-file <file>` checked against the hashes of the English texts, and the notices made of it, with the old text, the new text and the reason of every task.

import { text } from '../../../service/texts.mjs';
import { noticesOf } from '../notices/split.mjs';
import { entryOf, isFilled, isRussian, longTitleReason, oneLine, readGiven } from '../russian.mjs';

const HASHES = ['agreed', 'to'];
const TEXTS = ['title', 'was', 'doneWhen', 'why'];

const hashesOf = ({ agreed, hash }) => ({ agreed, to: hash });

function gapsOf(reworded, given) {
  const fields = reworded.flatMap(({ number }) => {
    const task = entryOf(entryOf(given.tasks)[number]);
    return [...HASHES.map((key) => [`tasks.${number}.${key}`, isFilled(task[key])]), ...TEXTS.map((key) => [`tasks.${number}.${key}`, isRussian(task[key])])];
  });
  return [['title', isRussian(given.title)], ...fields].filter(([, present]) => !present).map(([path]) => path);
}

function unfitReason(plan, reworded, given) {
  const of = `The Russian text of the refinement of plan ${plan.number}`;
  const gaps = gapsOf(reworded, given);
  if (gaps.length > 0) return `${of} is not complete, so nothing was sent. Missing: ${gaps.join(', ')}.`;
  const extra = Object.keys(given.tasks).filter((key) => !reworded.some(({ number }) => String(number) === key));
  if (extra.length > 0) return `${of} holds issue ${extra.join(', ')}, which is not refined, so nothing was sent.`;
  const stale = reworded.flatMap((task) => HASHES.filter((key) => given.tasks[task.number][key].trim() !== hashesOf(task)[key]).map((key) => `tasks.${task.number}.${key}`));
  if (stale.length > 0) return `${of} was made for another version of ${stale.join(', ')}, so nothing was sent: translate the changed text again and take its hash from source.`;
  return longTitleReason({ number: plan.number, title: oneLine(given.title) });
}

const under = (key, body) => `${text(key)}\n${body.trim()}`;

const shown = ({ number, role, slug }, { title, was, doneWhen, why }) => [
  `#${number} ${role}/${slug}: ${oneLine(title)}`,
  under('planRefinedWas', was),
  under('planRefinedNow', doneWhen),
  under('planRefinedWhy', why),
].join('\n\n');

/** The hashes of the agreed and the present Done when of every task, as both files of a refinement name them. */
export const sourceOf = ({ version }, reworded) => ({ version, tasks: Object.fromEntries(reworded.map((task) => [task.number, hashesOf(task)])) });

/** The `notices` of the refinement `{version, change}` of `plan`, `{number, url}`, in the Russian of `file`, or the `reason` the file does not fit the `reworded` tasks; a null file was not given. */
export function refinedNotices(plan, { version, change }, reworded, file) {
  if (file === null) return { reason: `The refinement of plan ${plan.number} goes to the bot in Russian, so nothing was sent: give its text with --ru-file <file>. Missing: ${gapsOf(reworded, {}).join(', ')}.` };
  const { reason: unread, given } = readGiven(file, '--ru-file');
  const reason = unread ?? unfitReason(plan, reworded, given);
  if (reason) return { reason };
  const head = { link: plan.url, title: oneLine(given.title), version, change, plan: '' };
  const body = reworded.map((task) => shown(task, given.tasks[task.number])).join('\n\n');
  return { notices: noticesOf(body, (part, parts) => (parts === 1 ? text('planRefined', head) : text('planRefinedPart', { ...head, part, parts }))) };
}
