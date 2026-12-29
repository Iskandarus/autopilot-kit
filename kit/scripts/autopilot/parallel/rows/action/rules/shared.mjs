// The rules more than one column has; a rule answers the action when it holds, else null.

import { capHolds, roundUnused, roundsOf } from '../../../../shift/rounds.mjs';
import { agentOptions } from '../../../agent.mjs';
import { resetAtText } from '../../../graphql-limit/local-time.mjs';
import { HOLD_LABEL } from '../../../issues.mjs';
import { groupsOfAgent } from '../../../testing/groups.mjs';
import { REVIEWER, TEST_DESIGNER, ask, toLead, waitFor, waitForOwner } from '../names.mjs';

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

const waitsIn = (task, ...states) => task.waits().filter(({ state }) => states.includes(state));

const lostText = ({ link, until, state, reason }) => (link === undefined ? `the moment "${until}" cannot be read` : `${link} is ${state}${reason ? `, ${reason}` : ''}`);

/** A wait outside the repository that will not end by itself or cannot be read, for the Lead unless a question on the task is open. */
export function lostWait(task) {
  const lost = waitsIn(task, 'cancelled', 'unknown');
  return lost.length > 0 ? openQuestion(task) ?? toLead(`it waits for what needs a decision: ${lost.map(lostText).join('; ')}`) : null;
}

/** What the task still waits for outside the repository, or null for nothing. */
export function openWaits(task) {
  const open = waitsIn(task, 'open');
  return open.length > 0 ? `waits for ${open.map(({ link, until }) => (link === undefined ? resetAtText(until) : `the open ${link}`)).join(', ')}` : null;
}

export const unreadJournal = ({ journal }) => (journal ? null : toLead('the run journal is not readable'));

/** The groups of the testers the journal's word for an agent names, none for another agent. */
export const groupsOfWritten = (written) => groupsOfAgent(written.split(/\s+/)[0]);

/** Who the journal's word for an agent names: the groups of a tester, a role or another agent, or none. */
function actorsOf(written) {
  const [name] = written.split(/\s+/);
  const groups = groupsOfWritten(written);
  if (groups.length > 0) return groups;
  return [...agentOptions(), REVIEWER, TEST_DESIGNER].includes(name) ? [name] : [];
}

/** A wait for `agents` of the task, each `{id, role}`, not ended; null for none. */
export function agentsAtWork(agents) {
  if (agents.length === 0) return null;
  const notEnded = `not ended in the run journal: ${agents.map(({ id }) => id).join(', ')}`;
  const actors = agents.map(({ role }) => actorsOf(role));
  if (actors.some((names) => names.length === 0)) return toLead(`an agent of the task whose role is not known is ${notEnded}`);
  return waitFor([...new Set(actors.flat())].join(', '), `an agent of the task is ${notEnded}`);
}

export const oddJournal = ({ journal: { odd } }) => (odd.length > 0 ? toLead(`a line of State in the run journal has another form than the kit writes: ${odd[0].slice(0, 200)}`) : null);

export const linesUnread = (count, file) => `${count === 1 ? 'one line' : `${count} lines`} of ${file} cannot be read`;

export function spentRounds({ root, row, journal: { events } }) {
  if (!capHolds(events, row.issue) || roundUnused(events, row.issue, root)) return null;
  return ask(`it has had ${roundsOf(events, row.issue).length} rounds and the owner has not acted since the last`);
}
