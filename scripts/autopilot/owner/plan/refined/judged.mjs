// The judgement of a fresh reviewer on the reworded tasks of an agreed plan: the file of `--judged <file>`, which holds for each task the agreed text, the hash of the new one, the tasks split out of it, whether all of it means the same and why.

import { entryOf, isFilled, readGiven } from '../russian.mjs';
import { hashOf, linesOf, normalized } from '../sections.mjs';
import { splitTasks } from './split.mjs';
import { agreedIn, isAsRecorded, isHeldPart, partsOf, standingOf } from './standing.mjs';
import { droppedReason } from './work.mjs';

const CRITERION = /^[ \t]*- \[ \]/;

const criteriaIn = (text) => linesOf(normalized(text)).filter(({ line, fenced }) => !fenced && CRITERION.test(line)).length;

const refuse = (reason) => `${reason}, so nothing was sent.`;

function entryReason(parent, { number, agreed, hash, whole }, entry) {
  if (entry === undefined) return refuse(`The file of --judged holds no judgement of issue ${number}`);
  const { was, to, same, why } = entryOf(entry);
  if (!isFilled(was) || hashOf(was) !== agreed) return refuse(`The judgement of issue ${number} does not start from the Done when the owner agreed: "was" is that text word for word, never a later wording`);
  if (to !== hash) return refuse(`The judgement of issue ${number} is of another text than its Done when as it reads now: have it judged again`);
  if (!isFilled(why)) return refuse(`The judgement of issue ${number} gives no reason in "why"`);
  if (same !== true) return `The reviewer did not find the new Done when of issue ${number} the same as the agreed one, so nothing was sent: ${why.trim()} The owner agrees the change with plan ${parent} --propose, or the agreed text goes back into the issue.`;
  const [before, now] = [criteriaIn(was), criteriaIn(whole)];
  return now < before ? refuse(`Issue ${number} has ${now} criteria where the owner agreed ${before}, and only the owner drops one, with plan ${parent} --propose`) : null;
}

/** True when one of the `parts` is not split out yet, or was dropped since. */
const joins = (agreement, parts) => parts.some(({ number }) => !isHeldPart(agreement, number));

/** The agreed tasks the judgement has to hold: those of `outside` and the source of each of the `split` tasks, each with the hash `agreed`, the `whole` text it is now with what was split out of it, or the `reason` nothing is split out of one. */
function rewordedTasks({ agreement, tasks, outside, readTask }, split) {
  const namedPartsOf = ({ number }) => split.filter(({ from }) => from === number);
  const judged = tasks.filter((task) => agreedIn(agreement, task.number) && (outside.includes(task) || namedPartsOf(task).length > 0));
  const asAgreed = judged.find(({ number, hash }) => hash === agreedIn(agreement, number).hash);
  if (asAgreed) return { reason: refuse(`Issue ${asAgreed.number} still reads as the owner agreed it, and nothing is split out of a task that keeps all of its text`) };
  const asBefore = judged.find((task) => joins(agreement, namedPartsOf(task)) && [task, ...namedPartsOf(task).filter((part) => isHeldPart(agreement, part.number))].every((each) => isAsRecorded(agreement, each)));
  if (asBefore) return { reason: refuse(`Issue ${asBefore.number} still reads as its refinement holds it, and nothing is split out of a task that keeps all of its text`) };
  const over = judged.find((task) => !task.open && standingOf(agreement, task, readTask).reason);
  if (over) return { reason: refuse(`Issue ${over.number} is closed and reads otherwise than agreed, and nothing is split out of a task whose work is over`) };
  return { reworded: judged.map((task) => ({ ...task, agreed: agreedIn(agreement, task.number).hash, whole: [task, ...namedPartsOf(task)].map(({ doneWhen }) => doneWhen).join('\n\n') })) };
}

/** Why a task split out of a `reworded` one before may not be left out of `split`, or null. */
function leftOutReason(parent, { root, agreement }, reworded, split) {
  const leftOut = reworded.flatMap(({ number }) => partsOf(agreement, number)).filter((part) => !split.some(({ number }) => number === part.number));
  for (const part of leftOut) {
    const reason = droppedReason(root, parent, part);
    if (reason) return reason;
  }
  return null;
}

/** The `reworded` tasks and the `split` ones the `file` of `--judged` lets stay in plan `parent` or join it, or the `reason` it does not; `scope` is the plan as it stands and a null file was not given. */
export function judgedTasks(parent, scope, file) {
  if (file === null) return { reason: refuse(`The Done when of issue ${scope.outside.map(({ number }) => number).join(', ')} is not one the owner agreed: give the judgement of a fresh reviewer with --judged <file>`) };
  const { reason: unread, given } = readGiven(file, '--judged');
  if (unread) return { reason: unread };
  const entries = entryOf(given.tasks);
  const { reason: unsplit, split } = splitTasks(parent, scope, entries);
  if (unsplit) return { reason: unsplit };
  const { reason: unfit, reworded } = rewordedTasks(scope, split);
  if (unfit) return { reason: unfit };
  const extra = Object.keys(entries).filter((key) => ![...reworded, ...split].some(({ number }) => String(number) === key));
  if (extra.length > 0) return { reason: refuse(`The file of --judged judges issue ${extra.join(', ')}, which plan ${parent} does not have to refine`) };
  for (const task of reworded) {
    const reason = entryReason(parent, task, entries[task.number]);
    if (reason) return { reason };
  }
  const begun = leftOutReason(parent, scope, reworded, split);
  return begun ? { reason: begun } : { reworded, split };
}
