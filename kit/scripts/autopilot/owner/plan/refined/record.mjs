// The refinement record: one fixed comment on the parent of an agreed plan that names each task whose Done when was made more exact, and the newest agreement of a parent with the refinements of it that count.

import { AT_LINE, PLAN_LINE, parseRecord, recordBodies } from '../record.mjs';

const HEAD = /^Plan refined: version ([1-9]\d{0,8}), change ([1-9]\d{0,8})$/;
const BY = 'By: the reviewer';
const REWORDED = /^Reworded: ([1-9]\d{0,8}) ([0-9a-f]{64}) ([0-9a-f]{64})$/;

const byNumber = (tasks) => [...tasks].sort((a, b) => a.number - b.number);

/** The text of a record of `{version, change, at, plan, reworded: [{number, agreed, hash}]}`, the tasks by number, `agreed` the hash of the Done when the owner agreed and `hash` that of the new one. */
export function refinedText({ version, change, at, plan, reworded }) {
  return [
    `Plan refined: version ${version}, change ${change}`,
    BY,
    `At: ${at}`,
    `Plan: ${plan}`,
    ...byNumber(reworded).map(({ number, agreed, hash }) => `Reworded: ${number} ${agreed} ${hash}`),
  ].join('\n');
}

function rewordedOf(line) {
  const found = REWORDED.exec(line);
  return found && found[2] !== found[3] ? { number: Number(found[1]), agreed: found[2], hash: found[3] } : null;
}

const isEachOnce = (tasks) => new Set(tasks.map(({ number }) => number)).size === tasks.length;

/** The refinement a comment body holds, or null when the body is not exactly the fixed form. */
export function parseRefined(body) {
  if (typeof body !== 'string') return null;
  const [first, , at, plan, ...rest] = body.split('\n');
  const [head, atLine, planLine] = [HEAD.exec(first), AT_LINE.exec(at ?? ''), PLAN_LINE.exec(plan ?? '')];
  const reworded = rest.map(rewordedOf);
  if (!head || !atLine || !planLine || reworded.length === 0 || reworded.includes(null) || !isEachOnce(reworded)) return null;
  const record = { version: Number(head[1]), change: Number(head[2]), at: atLine[1], plan: planLine[1], reworded };
  return refinedText(record) === body ? record : null;
}

/** True when every line of a refinement starts from what `agreement` holds. */
const isOf = (agreement) => ({ version, plan, reworded }) => version === agreement.version && plan === agreement.plan
  && reworded.every(({ number, agreed }) => agreement.tasks.some((task) => task.number === number && task.hash === agreed));

/** The newest agreement on issue `number` with `refinements`, the records after it that refine it, oldest first; null without an agreement. */
export function refinedAgreementOf(root, number) {
  const bodies = recordBodies(root, number);
  const at = bodies.findLastIndex((body) => parseRecord(body) !== null);
  if (at === -1) return null;
  const agreement = parseRecord(bodies[at]);
  return { ...agreement, refinements: bodies.slice(at + 1).map(parseRefined).filter(Boolean).filter(isOf(agreement)) };
}
