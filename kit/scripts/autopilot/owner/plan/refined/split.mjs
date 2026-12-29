// The tasks a judgement names as split out of agreed ones with `with`, each with its source, or why one of them may not join the plan.

import { entryOf, isFilled } from '../russian.mjs';
import { isWithin } from './record.mjs';
import { agreedIn, refinementOf, standingOf } from './standing.mjs';

const toOwner = (parent) => `the owner agrees it with plan ${parent} --propose.`;

/** Why a task the plan does not list has no agreed text to be compared with. */
export const noSource = (parent, number) => `Issue ${number} is split out of no agreed task, so there is no agreed text to compare it with: ${toOwner(parent)}`;

const isNumber = (value) => Number.isInteger(value) && value > 0;

/** Every number the entries name with `with`, as `{number, from}`, or the `reason` a list cannot be read. */
function namedIn(entries) {
  const named = [];
  for (const [from, entry] of Object.entries(entries)) {
    const { with: list = [] } = entryOf(entry);
    if (!Array.isArray(list) || !list.every(isNumber)) return { reason: `The judgement of issue ${from} has a "with" that is no list of issue numbers, so nothing was sent.` };
    named.push(...list.map((number) => ({ number, from: Number(from) })));
  }
  return { named };
}

/** Why the judgement of the `task` split out of issue `from` does not let it join, or null; `same` is only there when the reviewer judged that text alone too. */
function judgementReason(parent, task, from, entry) {
  if (entry.to !== task.hash) return `The judgement of issue ${from} does not hold in "to" of issue ${task.number} the hash of its Done when as it reads now, so nothing was sent: have it judged again.`;
  if (!Object.hasOwn(entry, 'same') || entry.same === true) return null;
  const why = isFilled(entry.why) ? entry.why.trim() : 'It gives no reason in "why".';
  return `The reviewer did not find the text of issue ${task.number} the same as what was split out of issue ${from}, so nothing was sent: ${why} The owner agrees the change with plan ${parent} --propose, or the text the reviewer found the same goes back into the issue.`;
}

function splitReason(parent, { agreement, tasks, readTask }, { number, from }, entries) {
  const source = agreedIn(agreement, from);
  if (!source) return `Issue ${number} is split out of issue ${from}, which the owner did not agree itself: ${toOwner(parent)}`;
  if (agreedIn(agreement, number)) return `Issue ${number} is a task the owner agreed itself, so it is split out of none, and nothing was sent.`;
  const task = tasks.find((each) => each.number === number);
  if (!task) return `Issue ${number} is no sub-issue of issue ${parent}, so it does not join the plan, and nothing was sent.`;
  if (!task.open && standingOf(agreement, task, readTask).reason) return `Issue ${number} is closed, so it does not join the plan: ${toOwner(parent)}`;
  if (!isWithin(source)(task)) return `Issue ${number} has another role than issue ${from} or an owner path that one was not agreed with, so it does not join the plan with it: ${toOwner(parent)}`;
  return judgementReason(parent, task, from, entryOf(entries[number]));
}

/** The `split` tasks the `entries` of a judgement name, each with its source `from`, or the `reason` one may not join or a task outside the plan is named by none. */
export function splitTasks(parent, scope, entries) {
  const { agreement, tasks, outside } = scope;
  const { reason, named } = namedIn(entries);
  const before = refinementOf(agreement, number);
  if (before && before.from !== from) return `Issue ${number} was split out of issue ${before.from} before and holds a part of what the owner agreed there, so it is not split out of issue ${from} too, and nothing was sent: give the part of issue ${from} an issue of its own.`;
  if (reason) return { reason };
  for (const [at, one] of named.entries()) {
    const twice = named.findIndex(({ number }) => number === one.number) !== at;
    const unfit = twice ? `The file of --judged names issue ${one.number} in "with" twice, so nothing was sent.` : splitReason(parent, scope, one, entries);
    if (unfit) return { reason: unfit };
  }
  const isNamed = ({ number }) => named.some((one) => one.number === number);
  const alone = outside.find((task) => !agreedIn(agreement, task.number) && !isNamed(task));
  if (alone) return { reason: noSource(parent, alone.number) };
  const sources = new Set(named.map(({ from }) => from));
  const left = tasks.find((task) => task.open && !isNamed(task) && sources.has(refinementOf(agreement, task.number)?.from));
  if (left) return { reason: `Issue ${left.number} was split out of issue ${refinementOf(agreement, left.number).from} before, so its judgement names it in "with" too, and nothing was sent.` };
  return { split: named.map(({ number, from }) => ({ ...tasks.find((task) => task.number === number), from })) };
}
