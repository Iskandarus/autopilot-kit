// The rules of a row in Blocked, in their order: the first that answers decides. A row with no blocker on record and no line that names its wait is never unblocked, since nothing says its wait is over.

import { countOf, openAmong } from '../../../waits/recorded.mjs';
import { toLead, unblock, waitFor } from '../names.mjs';
import { lostWait, numbersOf, onHold, openQuestion, openWaits, unreadBlockers, unreadIssue } from './shared.mjs';

const NOT_DONE = ['not_planned', 'duplicate'];

function openBlocker(task) {
  const open = openAmong(task.blockers());
  return open.length > 0 ? waitFor(null, `blocked by the open ${numbersOf(open)}`) : null;
}

function openWait(task) {
  const open = openWaits(task);
  return open ? waitFor(null, open) : null;
}

/** In a row whose lines name a wait, a recorded blocker of this repository closed with its work not done. */
function droppedBlocker(task) {
  const dropped = task.lines().length > 0 ? task.blockers().own.filter(({ reason }) => NOT_DONE.includes(reason)) : [];
  return dropped.length > 0 ? toLead(`a recorded blocker is closed and not done: ${numbersOf(dropped)}`) : null;
}

const noBlocker = (task) => (countOf(task.blockers()) === 0 && task.lines().length === 0 ? toLead('no blocker is recorded, so what it waits for is not known') : null);

function allClosed(task) {
  if (task.lines().length > 0) return unblock(`what it waited for is done: ${task.waits().map(({ link, until }) => link ?? until).join(', ')}`);
  const { own, outside } = task.blockers();
  return unblock(`every recorded blocker is closed: ${[...own, ...outside].map(({ number, link }) => number ?? link).join(', ')}`);
}

/** What keeps a row in Blocked when its waits are known. */
export const KEEPS_BLOCKED = [unreadIssue, onHold, unreadBlockers, lostWait, openBlocker, openWait, openQuestion, droppedBlocker];

export const BLOCKED = [...KEEPS_BLOCKED, noBlocker, allClosed];
