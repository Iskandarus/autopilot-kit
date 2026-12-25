// The rules the columns in flight share: what cannot be read, the agents at work by the journal and by the events of `launch`, who else holds the row, its worktree and a push that conflicted.

import { existsSync } from 'node:fs';
import { PUSHED, PUSH_CONFLICT } from '../../../../../push/events.mjs';
import { currentBranch } from '../../../../../solo/guard.mjs';
import { startsNotEnded, waitingLaunches } from '../../../../../shift/launch/passes.mjs';
import { toLead } from '../../names.mjs';
import { agentsAtWork, linesUnread, oddJournal, onHold, openQuestion, unreadIssue, unreadJournal } from '../shared.mjs';

const CONFLICT = 'conflict';

/** The events that send the work of a task back. */
export const SENT_BACK = ['reopen', 'sent_back'];

const unreadBoard = (task, { byBoard }) => (byBoard ? null : toLead('the board is not readable, so its column is only the copy of the roadmap'));

const noRun = ({ journal }) => (journal.eventsFile === null ? toLead('no run journal is open, so its agents are not known: run start') : null);

const startsAtWork = ({ launchOn, own }) => (launchOn ? startsNotEnded(own()) : []);

const isIn = (agents) => ({ agent }) => agents.some(({ id }) => id === agent);

/** The agents of the lines not ended, and those of the starts whose agent has no line at all. */
function atWork(task) {
  const { agents, ended } = task.journal;
  const unlined = startsAtWork(task).filter((start) => !isIn([...agents, ...ended])(start));
  return agentsAtWork([...agents, ...unlined.map(({ agent, role }) => ({ id: agent, role: String(role) }))]);
}

function endNotRecorded(task) {
  const { row, journal } = task;
  const [start] = startsAtWork(task).filter(isIn(journal.ended));
  return start ? toLead(`the line of ${start.agent} is ended and its end is not recorded: run launch ${row.issue} --ended ${start.agent} <outcome>`) : null;
}

/** The `events` after the last one of `names`, all of them without one. */
export const afterLast = (events, names) => events.slice(events.findLastIndex(({ event }) => names.includes(event)) + 1);

/** A launch that waits for its agent, by its line or its event since the last push: that agent may be at work. */
function launchWaits({ row, journal, launchOn, own }) {
  const [waiting] = [...journal.launches, ...(launchOn ? waitingLaunches(afterLast(own(), [PUSHED])) : [])];
  return waiting ? toLead(`a launch of ${waiting.role} waits for its agent: record its start with launch ${row.issue} ${waiting.role} --started <agent id>, or launch it again when no such agent runs`) : null;
}

/** An ended line of State whose role `isOne` takes and whose agent no event of the task names: it was started and ended by hand. */
export function endedUnrecorded({ journal, own }, isOne) {
  const known = own().map(({ agent }) => agent);
  return journal.ended.find(({ id, role }) => isOne(role) && !known.includes(id));
}

export function torn(task) {
  const [log] = task.torn();
  return log ? toLead(`${linesUnread(log.skippedLines, log.name)}, so what was done on it is not known`) : null;
}

export const UNREADABLE = [unreadBoard, unreadIssue];
export const HELD = [unreadJournal, noRun, atWork, endNotRecorded, oddJournal, onHold, openQuestion, launchWaits];

/** No branch to work on, or its worktree gone or on another branch; a detached one may be in the middle of a rebase. */
export function noWorktree({ row, task }) {
  const begun = task();
  if (!begun) return toLead(`issue ${row.issue} has no begin event in the run journals`);
  if (!existsSync(begun.worktree)) return toLead(`its worktree ${begun.worktree} is gone: begin it again`);
  const current = currentBranch(begun.worktree);
  return current && current !== begun.branch ? toLead(`its worktree is on ${current}, not on ${begun.branch}`) : null;
}

/** Why its worktree cannot be pushed, reviewed or tested as it is. */
export const unfitWorktree = ({ refusal }) => (refusal() ? toLead(refusal()) : null);

/** The last push of the task, since the last event of `names` when given, stopped at a conflict. */
export const conflictedSince = (names) => ({ row, own }) => {
  const last = afterLast(own(), names).findLast(({ event }) => event === PUSHED || event === PUSH_CONFLICT);
  if (last?.event !== PUSH_CONFLICT) return null;
  return toLead(`its last push conflicts with origin/main in ${[last.files].flat().join(', ')}: a round ${CONFLICT} of ${row.issue} brings it back to its author`);
};
