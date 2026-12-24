// The rules more than one column has; a rule answers the action when it holds, else null.

import { HOLD_LABEL } from '../../../issues.mjs';
import { toLead, waitForOwner } from '../names.mjs';

const BLOCKERS_PAGE = 30;

export const unreadIssue = ({ issue }) => (issue ? null : toLead('the issue is not readable'));

export const onHold = ({ issue }) => (issue.labels.includes(HOLD_LABEL) ? waitForOwner(`the owner's label ${HOLD_LABEL} is on it`) : null);

const inState = (state) => (blocker) => String(blocker.state).toLowerCase() === state;
const isOpen = inState('open');
const isClosed = inState('closed');

export const numbersOf = (blockers) => blockers.map(({ number }) => number).join(', ');

export const openAmong = (blockers) => blockers.filter(isOpen);

export function unreadBlockers(task) {
  const blockers = task.blockers();
  if (!blockers) return toLead('the blockers are not readable');
  if (blockers.length >= BLOCKERS_PAGE) return toLead(`the blockers are not readable past the first ${BLOCKERS_PAGE}`);
  const unknown = blockers.filter((blocker) => !isOpen(blocker) && !isClosed(blocker));
  return unknown.length > 0 ? toLead(`the blockers are not readable: ${numbersOf(unknown)} is neither open nor closed`) : null;
}

export function openQuestion({ questions }) {
  if (!questions) return toLead('the open questions are not readable');
  if (questions.length === 0) return null;
  if (questions.some(({ asked }) => asked !== false)) return waitForOwner('the owner has not answered its question');
  return toLead('its question was not asked yet: the owner has not seen it');
}
