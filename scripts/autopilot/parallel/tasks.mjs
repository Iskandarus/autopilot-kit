// A task's status: the board is its source, and the task's roadmap row in the service carries a copy.

import { clearPosted, keep, setHandedOverFrom } from '../service/state.mjs';
import { issueView } from './issues.mjs';
import { NO_AGENT, roleOfBranch, trySetAgent } from './agent.mjs';
import { openCard, columnOf } from './card/open.mjs';
import { unarchiveCard } from './card/unarchive.mjs';
import { STATUS, trySetStatus } from './project.mjs';

export function stepOf(title) {
  return Object.keys(STATUS).find((step) => STATUS[step] === title) ?? null;
}

async function tryRow(change) {
  try {
    return await change();
  } catch (error) {
    console.warn(`Roadmap row not changed: ${error.message}`);
    return false;
  }
}

const CLEARS_AGENT = ['readytest', 'done', 'cancelled'];

function leftColumn(root, { card }) {
  try {
    return card ? columnOf(root, card) : '';
  } catch {
    return '';
  }
}

/** Moves the card to the column of `step`, opening it unless `handed` is its opened card; an archived card is left as it is unless `unarchive` brings it back first; reads the issue for its `url` unless the step gives it, null when the step could not read it; answers `opened` for the writes that follow. */
export async function moveTask({ root, service }, number, step, handed, { unarchive = false, url = issueView(root, number).url } = {}) {
  const opened = handed ? { ...handed, url } : openCard(root, number, url, { archivedByRest: unarchive });
  const from = leftColumn(root, opened);
  const archived = opened.card?.archived === true;
  if (archived && !unarchive) return { board: false, row: false, agent: null, archived: true, from, opened };
  if (archived) unarchiveCard(root, opened);
  const board = trySetStatus(root, number, STATUS[step], opened);
  const row = await tryRow(() => service.setRowStatus(number, step));
  const agent = CLEARS_AGENT.includes(step) ? trySetAgent(root, number, NO_AGENT, opened) : null;
  return { board, row, agent, from, opened, ...(archived ? { cardUnarchived: true } : {}) };
}

export function assignAgent({ root }, number, name, opened) {
  return trySetAgent(root, number, name, opened);
}

export function assignBranchRole(context, number, branch, opened) {
  const role = roleOfBranch(branch);
  return role ? { role, ...assignAgent(context, number, role, opened) } : null;
}

/** Moves the card on the owner's press, bringing an archived one back first (`cardUnarchived: true`); throws when the card did not move. */
export async function moveTaskOrFail(context, number, step) {
  const moved = await moveTask(context, number, step, undefined, { unarchive: true });
  if (!moved.board) throw new Error(`The card of issue ${number} did not move to ${STATUS[step]}.`);
  return moved;
}

/** Moves the task to the owner, remembering the column it left, with `stateNotKept` when that column could not be kept. */
export async function handOver(context, number) {
  const opened = openCard(context.root, number);
  const from = stepOf(leftColumn(context.root, opened));
  const kept = from === 'owner' ? {} : keep(() => setHandedOverFrom(context.stateDir, number, from, context.stateLock));
  return { ...(await moveTask(context, number, 'owner', opened)), ...kept };
}

function notMovedAfterLostMark(number, again, { posted, stateNotKept, why }) {
  const [kind] = posted.split(' ');
  return { ok: false, stateNotKept, reason: `The owner already has the ${kind} in the bot, but the card of issue ${number} did not move to ${STATUS.owner}${why ? ` (${why})` : ''}. Do not call ${again} again: its mark was not kept, so the owner would get the ${kind} twice.` };
}

function notCleared(number, again, { posted, stateNotKept }) {
  const [kind] = posted.split(' ');
  return { ok: false, retry: true, stateNotKept, reason: `The owner has the ${kind} and the card of issue ${number} is in ${STATUS.owner}, but the mark of the ${kind} could not be cleared. Call ${again} again; nothing is posted twice.` };
}

/** Hands the task over after the post `posted`, whose mark was lost when `stateNotKept` says why: `{refusal}` when the card did not move or the kept mark was not cleared, to retry only while that mark is kept, else the `stateNotKept` of any mark. */
export async function handOverOrRetry(context, number, again, posted, { stateNotKept } = {}) {
  let moved;
  try {
    moved = await handOver(context, number);
  } catch (error) {
    if (!stateNotKept) throw error;
    return { refusal: notMovedAfterLostMark(number, again, { posted, stateNotKept, why: error.message.replace(/\s+/g, ' ').slice(0, 300) }) };
  }
  if (moved.board) {
    const cleared = keep(() => clearPosted(context.stateDir, posted, context.stateLock));
    if (!stateNotKept && cleared.stateNotKept) return { refusal: notCleared(number, again, { posted, stateNotKept: cleared.stateNotKept }) };
    const reason = stateNotKept ?? moved.stateNotKept;
    return reason ? { stateNotKept: reason } : {};
  }
  if (stateNotKept) return { refusal: notMovedAfterLostMark(number, again, { posted, stateNotKept }) };
  return { refusal: { ok: false, retry: true, reason: `The card of issue ${number} did not move to ${STATUS.owner}, and the owner has been told already. Call ${again} again; nothing is posted twice.` } };
}

/** Moves the card to Done and clears its Agent, with the outcome of that in `agent`; an archived card is written with nothing and answers `archived: true`; throws when the card did not move. */
export function finishCard({ root }, number) {
  const opened = openCard(root, number, issueView(root, number).url);
  if (opened.card?.archived) return { agent: { ok: true }, archived: true };
  if (!trySetStatus(root, number, STATUS.done, opened)) throw new Error(`The card of issue ${number} did not move to Done.`);
  return { agent: trySetAgent(root, number, NO_AGENT, opened) };
}

/** Sets the status of the task's row to `step`; false when the service refused it. */
export const setRow = ({ service }, number, step) => tryRow(() => service.setRowStatus(number, step));

/** Takes the row of the issue off the roadmap; false when the service refused it. */
export const dropRow = ({ service }, number) => tryRow(async () => {
  await service.removeRow(number);
  return true;
});

/** Moves the card to Done and takes the row off the roadmap; answers `{agent, row}`. */
export async function finishTask(context, number) {
  const finished = finishCard(context, number);
  return { ...finished, row: await dropRow(context, number) };
}

export async function syncRows(service, changes, closed) {
  let changed = 0;
  for (const { issue, status } of changes) {
    if (await tryRow(() => service.setRowStatus(issue, status))) changed += 1;
  }
  for (const { issue } of closed) {
    if (await tryRow(() => service.removeRow(issue))) changed += 1;
  }
  return changed;
}
