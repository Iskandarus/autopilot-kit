// The Russian text of a refinement for the bot: the file of `--ru-file <file>` checked against the hashes of the English texts, and the notices made of it, with the old text, the new text and the reason of every reworded task and the tasks split out of it.

import { text } from '../../../service/texts.mjs';
import { noticesOf } from '../notices/split.mjs';
import { entryOf, isFilled, isRussian, longTitleReason, oneLine, pathLines, readGiven, shownTitle } from '../russian.mjs';

const hashesOf = ({ agreed, hash }) => (agreed ? { agreed, to: hash } : { to: hash });

const textsOf = ({ agreed }) => (agreed ? ['title', 'was', 'doneWhen', 'why'] : ['title', 'doneWhen']);

function gapsOf(tasks, given) {
  const fields = tasks.flatMap((task) => {
    const { number } = task;
    const texts = entryOf(entryOf(given.tasks)[number]);
    return [...Object.keys(hashesOf(task)).map((key) => [`tasks.${number}.${key}`, isFilled(texts[key])]), ...textsOf(task).map((key) => [`tasks.${number}.${key}`, isRussian(texts[key])])];
  });
  return [['title', isRussian(given.title)], ...fields].filter(([, present]) => !present).map(([path]) => path);
}

function unfitReason(plan, tasks, given) {
  const of = `The Russian text of the refinement of plan ${plan.number}`;
  const gaps = gapsOf(tasks, given);
  if (gaps.length > 0) return `${of} is not complete, so nothing was sent. Missing: ${gaps.join(', ')}.`;
  const extra = Object.keys(given.tasks).filter((key) => !tasks.some(({ number }) => String(number) === key));
  if (extra.length > 0) return `${of} holds issue ${extra.join(', ')}, which is not refined, so nothing was sent.`;
  const stale = tasks.flatMap((task) => Object.entries(hashesOf(task)).filter(([key, hash]) => given.tasks[task.number][key].trim() !== hash).map(([key]) => `tasks.${task.number}.${key}`));
  if (stale.length > 0) return `${of} was made for another version of ${stale.join(', ')}, so nothing was sent: translate the changed text again and take its hash from source.`;
  return longTitleReason({ number: plan.number, title: oneLine(given.title) });
}

const under = (key, body) => `${text(key)}\n${body.trim()}`;

const named = (task, title) => `#${task.number} ${task.role}/${task.slug}: ${shownTitle(task, title)}`;

const shownSplit = (task, { title, doneWhen }) => [`${text('planRefinedSplit', { from: task.from })} ${named(task, title)}`, ...pathLines(task), doneWhen.trim()].join('\n');

function shown({ number, role, slug }, split, texts) {
  const { title, was, doneWhen, why } = texts[number];
  return [
    named({ number, role, slug }, title),
    under('planRefinedWas', was),
    under('planRefinedNow', doneWhen),
    ...split.filter(({ from }) => from === number).map((task) => shownSplit(task, texts[task.number])),
    under('planRefinedWhy', why),
  ].join('\n\n');
}

/** The hashes of the agreed and the present Done when of each of `tasks`, the present one alone for a task that is not agreed itself, as both files of a refinement name them. */
export const sourceOf = ({ version }, tasks) => ({ version, tasks: Object.fromEntries(tasks.map((task) => [task.number, hashesOf(task)])) });

/** The `notices` of the refinement `{version, change}` of `plan`, `{number, url}`, in the Russian of `file`, or the `reason` the file does not fit the `reworded` tasks and the `split` ones; a null file was not given. */
export function refinedNotices(plan, { version, change }, { reworded, split }, file) {
  const tasks = [...reworded, ...split];
  if (file === null) return { reason: `The refinement of plan ${plan.number} goes to the bot in Russian, so nothing was sent: give its text with --ru-file <file>. Missing: ${gapsOf(tasks, {}).join(', ')}.` };
  const { reason: unread, given } = readGiven(file, '--ru-file');
  const reason = unread ?? unfitReason(plan, tasks, given);
  if (reason) return { reason };
  const head = { link: plan.url, title: oneLine(given.title), version, change, plan: '' };
  const body = reworded.map((task) => shown(task, split, given.tasks)).join('\n\n');
  return { notices: noticesOf(body, (part, parts) => (parts === 1 ? text('planRefined', head) : text('planRefinedPart', { ...head, part, parts }))) };
}
