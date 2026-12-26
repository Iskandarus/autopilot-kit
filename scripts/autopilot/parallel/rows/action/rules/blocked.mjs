// The rules of a row in Blocked, in their order: the first that answers decides. A row with no blocker on record is never unblocked, since nothing says its wait is over.

import { toLead, unblock, waitFor } from '../names.mjs';
import { numbersOf, onHold, openAmong, openQuestion, unreadBlockers, unreadIssue } from './shared.mjs';

function openBlocker(task) {
  const open = openAmong(task.blockers());
  return open.length > 0 ? waitFor(null, `blocked by the open ${numbersOf(open)}`) : null;
}

const noBlocker = (task) => (task.blockers().length === 0 ? toLead('no blocker is recorded, so what it waits for is not known') : null);

const allClosed = (task) => unblock(`every recorded blocker is closed: ${numbersOf(task.blockers())}`);

export const BLOCKED = [unreadIssue, onHold, unreadBlockers, openBlocker, openQuestion, noBlocker, allClosed];
