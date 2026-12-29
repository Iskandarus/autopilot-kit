// The judgement of a separate reviewer on the short texts of a plan: the file of `--judged <file>`, which holds the hash of the texts it is of, whether they keep what the owner decides on and why.

import { createHash } from 'node:crypto';
import { byNumber, isFilled, readGiven, sourceOf } from '../russian.mjs';
import { PLAN_PARTS } from '../sections.mjs';
import { SHORT_PARTS, shortReason } from './short.mjs';

/** The hash of every text of the Russian file, full and short, with the owner paths, whatever the layout of the file. */
function textsHashOf({ number, tasks, given: { title, plan, tasks: translated, short } }) {
  const numbers = byNumber(tasks).map((task) => task.number);
  const texts = [
    number,
    title,
    [plan.hash, ...PLAN_PARTS.map((part) => plan[part])],
    numbers.map((task) => [task, translated[task].hash, translated[task].title, translated[task].doneWhen, translated[task].ownerPaths ?? []]),
    [short.lead, ...SHORT_PARTS.map((part) => [short[part].sentence, short[part].points])],
    numbers.map((task) => [task, short.tasks[task].outcome, short.tasks[task].points]),
  ];
  return createHash('sha256').update(JSON.stringify(texts)).digest('hex');
}

function judgedReason(number, texts, file) {
  if (file === null) return `Plan ${number} goes to the owner with short texts, so nothing was sent: give the judgement of a separate reviewer on them with --judged <file>.`;
  const { reason: unread, given } = readGiven(file, '--judged');
  if (unread) return unread;
  if (given.texts !== texts) return `The judgement of plan ${number} is of other texts than the file of --ru-file holds, so nothing was sent: have the texts judged again.`;
  if (!isFilled(given.why)) return `The judgement of plan ${number} gives no reason in "why", so nothing was sent.`;
  return given.same === true ? null : `The reviewer found that the short texts of plan ${number} leave out or change something the owner decides on, so nothing was sent: ${given.why.trim()}`;
}

/** `{reason, source}` when the short texts of `russian` or the judgement in the `file` of `--judged` do not let its page go out, `source` with the hash `texts` once the texts can be judged, or null; a null file was not given. */
export function refusedPage(russian, file) {
  const source = sourceOf(russian);
  const unfit = shortReason(russian);
  if (unfit) return { reason: unfit, source };
  const texts = textsHashOf(russian);
  const reason = judgedReason(russian.number, texts, file);
  return reason ? { reason, source: { ...source, texts } } : null;
}
