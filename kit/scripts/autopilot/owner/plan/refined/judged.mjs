// The judgement of a fresh reviewer on the reworded tasks of an agreed plan: the file of `--judged <file>`, which holds for each task the agreed text, the hash of the new one, whether both mean the same and why.

import { entryOf, isFilled, readGiven } from '../russian.mjs';
import { hashOf, linesOf, normalized } from '../sections.mjs';

const CRITERION = /^[ \t]*- \[ \]/;

const criteriaIn = (text) => linesOf(normalized(text)).filter(({ line, fenced }) => !fenced && CRITERION.test(line)).length;

const refuse = (reason) => `${reason}, so nothing was sent.`;

function entryReason(parent, { number, agreed, hash, doneWhen }, entry) {
  if (entry === undefined) return refuse(`The file of --judged holds no judgement of issue ${number}`);
  const { was, to, same, why } = entryOf(entry);
  if (!isFilled(was) || hashOf(was) !== agreed) return refuse(`The judgement of issue ${number} does not start from the Done when the owner agreed: "was" is that text word for word, never a later wording`);
  if (to !== hash) return refuse(`The judgement of issue ${number} is of another text than its Done when as it reads now: have it judged again`);
  if (!isFilled(why)) return refuse(`The judgement of issue ${number} gives no reason in "why"`);
  if (same !== true) return `The reviewer did not find the new Done when of issue ${number} the same as the agreed one, so nothing was sent: ${why.trim()} The owner agrees the change with plan ${parent} --propose, or the agreed text goes back into the issue.`;
  const [before, now] = [criteriaIn(was), criteriaIn(doneWhen)];
  return now < before ? refuse(`Issue ${number} has ${now} criteria where the owner agreed ${before}, and only the owner drops one, with plan ${parent} --propose`) : null;
}

/** The reason the `file` of `--judged` does not let the `reworded` tasks, each `{number, agreed, hash, doneWhen}`, stay in plan `parent`, or null; a null file was not given. */
export function judgedReason(parent, reworded, file) {
  const numbers = reworded.map(({ number }) => String(number));
  if (file === null) return refuse(`The Done when of issue ${numbers.join(', ')} is not the one the owner agreed: give the judgement of a fresh reviewer with --judged <file>`);
  const { reason, given } = readGiven(file, '--judged');
  if (reason) return reason;
  const tasks = entryOf(given.tasks);
  const extra = Object.keys(tasks).filter((key) => !numbers.includes(key));
  if (extra.length > 0) return refuse(`The file of --judged judges issue ${extra.join(', ')}, which plan ${parent} does not have to refine`);
  for (const task of reworded) {
    const unfit = entryReason(parent, task, tasks[task.number]);
    if (unfit) return unfit;
  }
  return null;
}
