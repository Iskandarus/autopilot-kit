// The rules of a row in Blocked, in their order: the first that answers decides. A row with no blocker on record is never unblocked, since nothing says its wait is over.

import { HOLD_LABEL } from '../../../issues.mjs';
import { toLead, unblock, waitFor, waitForOwner } from '../names.mjs';
import { openQuestion, unreadIssue } from './shared.mjs';

const onHold = ({ issue }) => (issue.labels.includes(HOLD_LABEL) ? waitForOwner(`the owner's label ${HOLD_LABEL} is on it`) : null);

const unreadBlockers = ({ blockers }) => (blockers ? null : toLead('the blockers are not readable'));

const numbers = (blockers) => blockers.map(({ number }) => number).join(', ');

function openBlocker({ blockers }) {
  const open = blockers.filter((blocker) => blocker.open);
  return open.length > 0 ? waitFor(null, `blocked by the open ${numbers(open)}`) : null;
}

const noBlocker = ({ blockers }) => (blockers.length === 0 ? toLead('no blocker is recorded, so what it waits for is not known') : null);

const allClosed = ({ blockers }) => unblock(`every recorded blocker is closed: ${numbers(blockers)}`);

export const BLOCKED = [unreadIssue, onHold, unreadBlockers, openBlocker, openQuestion, noBlocker, allClosed];
