// The refinement record: one fixed comment on the parent of an agreed plan that names each task whose Done when was made more exact and each task split out of one, and the newest agreement of a parent with the refinements of it that count.

import { AT_LINE, BETWEEN_PATHS, PLAN_LINE, parseRecord, pathsEnding, recordBodies } from '../record.mjs';
import { isOwnerPathEntry } from '../sections.mjs';

const HEAD = /^Plan refined: version ([1-9]\d{0,8}), change ([1-9]\d{0,8})$/;
const BY = 'By: the reviewer';
const REWORDED = /^Reworded: ([1-9]\d{0,8}) ([0-9a-f]{64}) ([0-9a-f]{64})$/;
const SPLIT = /^Split: ([1-9]\d{0,8}) ([a-z][a-z0-9-]*)\/([a-z0-9]+(?:-[a-z0-9]+)*) ([0-9a-f]{64}) from ([1-9]\d{0,8})(?: (.+))?$/;

const byNumber = (tasks) => [...tasks].sort((a, b) => a.number - b.number);

/** The text of a record of `{version, change, at, plan, reworded: [{number, agreed, hash}], split: [{number, role, slug, hash, from, ownerPaths}]}`, the tasks by number, `agreed` the hash of the Done when the owner agreed, `hash` that of the present one and `from` the reworded task one is split out of. */
export function refinedText({ version, change, at, plan, reworded, split }) {
  return [
    `Plan refined: version ${version}, change ${change}`,
    BY,
    `At: ${at}`,
    `Plan: ${plan}`,
    ...byNumber(reworded).map(({ number, agreed, hash }) => `Reworded: ${number} ${agreed} ${hash}`),
    ...byNumber(split).map((task) => `Split: ${task.number} ${task.role}/${task.slug} ${task.hash} from ${task.from}${pathsEnding(task)}`),
  ].join('\n');
}

function rewordedOf(line) {
  const found = REWORDED.exec(line);
  return found && found[2] !== found[3] ? { number: Number(found[1]), agreed: found[2], hash: found[3] } : null;
}

function splitOf(line) {
  const found = SPLIT.exec(line);
  const ownerPaths = found?.[6]?.split(BETWEEN_PATHS);
  if (!found || ownerPaths?.every(isOwnerPathEntry) === false) return null;
  return { number: Number(found[1]), role: found[2], slug: found[3], hash: found[4], from: Number(found[5]), ...(ownerPaths ? { ownerPaths } : {}) };
}

const isEachOnce = (tasks) => new Set(tasks.map(({ number }) => number)).size === tasks.length;

/** The refinement a comment body holds, or null when the body is not exactly the fixed form. */
export function parseRefined(body) {
  if (typeof body !== 'string') return null;
  const [first, , at, plan, ...rest] = body.split('\n');
  const [head, atLine, planLine] = [HEAD.exec(first), AT_LINE.exec(at ?? ''), PLAN_LINE.exec(plan ?? '')];
  const reworded = rest.map(rewordedOf).filter(Boolean);
  const split = rest.map(splitOf).filter(Boolean);
  const isWhole = reworded.length + split.length === rest.length && isEachOnce([...reworded, ...split]);
  if (!head || !atLine || !planLine || reworded.length === 0 || !isWhole) return null;
  const record = { version: Number(head[1]), change: Number(head[2]), at: atLine[1], plan: planLine[1], reworded, split };
  return refinedText(record) === body ? record : null;
}

/** True when a task split out may have the role and the owner paths it names: those of its `source`, a task the owner agreed. */
export const isWithin = (source) => ({ role, ownerPaths = [] }) => role === source.role && ownerPaths.every((entry) => (source.ownerPaths ?? []).includes(entry));

/** True when every line of a refinement starts from what `agreement` holds. */
function isOf(agreement) {
  const agreedOf = (number) => agreement.tasks.find((task) => task.number === number);
  return ({ version, plan, reworded, split }) => version === agreement.version && plan === agreement.plan
    && reworded.every(({ number, agreed }) => agreedOf(number)?.hash === agreed)
    && split.every((task) => !agreedOf(task.number) && reworded.some(({ number }) => number === task.from) && isWithin(agreedOf(task.from))(task));
}

/** The newest agreement on issue `number` with `refinements`, the records after it that refine it, oldest first; null without an agreement; the signed-in `login` is read when not given. */
export function refinedAgreementOf(root, number, login = undefined) {
  const bodies = recordBodies(root, number, login);
  const at = bodies.findLastIndex((body) => parseRecord(body) !== null);
  if (at === -1) return null;
  const agreement = parseRecord(bodies[at]);
  return { ...agreement, refinements: bodies.slice(at + 1).map(parseRefined).filter(Boolean).filter(isOf(agreement)) };
}
