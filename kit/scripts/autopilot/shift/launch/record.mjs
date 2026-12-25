// What the launches leave in the run: their events and the lines of the agents in the task's block of State.

import { agentOf } from '../../run/in-flight/tasks.mjs';
import { logEvent } from '../../run/events.mjs';
import { changeTaskBlocks, currentJournal, hasState, readTaskLines } from '../../run/journal.mjs';
import { endOfText } from '../../run/sections.mjs';
import { allEvents, ofIssue } from '../../parallel/testing/verdicts.mjs';
import { AGENT_ENDED, AGENT_STARTED, DONE, LAUNCHED, writes } from './passes.mjs';

const PENDING = /^- launch:\s*([^|\s]+)/;
const ENDED = /\|\s*ended\b[^|]*$/;
const WHOLE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** The open journal as `{journal}`, or the `reason` nothing can be recorded in it. */
export function openJournal(root) {
  const journal = currentJournal(root);
  if (!journal) return { reason: 'There is no run journal: run start first.' };
  return hasState(journal) ? { journal } : { reason: 'The run journal has no section State: put its heading `## State` back, then call launch again.' };
}

const timeOf = ({ now = Date.now }) => new Date(now()).toISOString();

const pendingRole = (line) => PENDING.exec(line)?.[1] ?? null;

const isLineOf = (id) => (line) => agentOf(line)?.id === id;

/** Whether one launch takes the place of another that waits: at most one agent that writes waits at a time, and one of each other role. */
const replaces = (role, other) => other === role || (writes(role) && writes(other));

const append = (lines, line) => lines.toSpliced(endOfText(lines), 0, line);

/** Puts `line` where the first line of a waiting launch that `role` replaces stands in the blocks of the task, dropping the others, or after the last line of the first block. */
function inPlaceOfWaiting(blocks, role, line) {
  const waits = (held) => pendingRole(held) !== null && replaces(role, pendingRole(held));
  const unplaced = [line];
  const placed = blocks.map((block) => block.flatMap((held) => (waits(held) ? unplaced.splice(0) : [held])));
  return unplaced.length === 0 ? placed : placed.with(0, append(placed[0], line));
}

const agentLine = (id, role, model, time) => `- agent: ${id} | ${role} | ${model} | ${time} | -`;

/** Records a launch: its event, with the branch and the head the task stands at, and the line that waits for its agent. */
export function recordLaunch(context, journal, { issue, role, tier, model, branch = null, head = null }) {
  logEvent(context.root, LAUNCHED, { issue, role, tier, model, branch, head }, journal);
  changeTaskBlocks(journal, issue, (blocks) => inPlaceOfWaiting(blocks, role, `- launch: ${role} | ${model} | ${timeOf(context)}`));
}

/** The launch of `role` that waits for its agent: the last event among the launches and starts it could replace, when that is a launch of the role itself. */
function waitingLaunch(own, role) {
  const last = own.findLast(({ event, role: other }) => [LAUNCHED, AGENT_STARTED].includes(event) && replaces(role, other));
  return last?.event === LAUNCHED && last.role === role ? last : null;
}

const known = (own, id) => own.some(({ agent }) => agent === id);

/** Writes the line of the start `last` when it was cut before it: the agent has neither a line nor an end. */
function repairLine(journal, own, { issue, role, agent, ts }) {
  if (own.some((event) => event.event === AGENT_ENDED && event.agent === agent) || readTaskLines(journal, issue).some(isLineOf(agent))) return;
  const model = own.findLast((event) => event.event === LAUNCHED && event.role === role)?.model ?? '-';
  changeTaskBlocks(journal, issue, (blocks) => inPlaceOfWaiting(blocks, role, agentLine(agent, role, model, ts)));
}

/** Records that the launch of `role` became the agent `started`: a repeat changes nothing but a line that is missing. */
export function recordStart(context, { issue, role, started }) {
  const { root } = context;
  const { journal, reason } = openJournal(root);
  if (reason) return { ok: false, reason };
  const own = ofIssue(allEvents(root), issue);
  const answer = { ok: true, issue, role, agent: started };
  const launch = waitingLaunch(own, role);
  if (!launch) {
    const last = own.findLast(({ event, role: other }) => event === AGENT_STARTED && other === role);
    if (last?.agent !== started) return { ok: false, reason: `No launch of ${role} on task ${issue} waits for its agent: run launch ${issue} ${role} first.` };
    repairLine(journal, own, last);
    return answer;
  }
  if (known(own, started) || readTaskLines(journal, issue).some(isLineOf(started))) {
    return { ok: false, reason: `The agent ${started} is already recorded on task ${issue}: name the id of the agent this launch started, and take out a line of it written by hand first.` };
  }
  logEvent(root, AGENT_STARTED, { issue, role, agent: started }, journal);
  changeTaskBlocks(journal, issue, (blocks) => inPlaceOfWaiting(blocks, role, agentLine(started, role, launch.model, timeOf(context))));
  return answer;
}

/** A time by which the agent of `line` had begun, the end of the minute for a whole one, null when it is missing or not whole. */
function beganBy(line) {
  const time = line?.split('|')[3]?.trim() ?? '';
  return WHOLE_TIME.test(time) ? time.replace(/(T\d{2}:\d{2}):00(\.0+)?/, '$1:59.999') : null;
}

const endLine = (line) => (ENDED.test(line) ? line : line.replace(/\s*$/, (space) => ` | ended${space}`));

/** Records that the agent `ended` with `outcome`: a repeat changes nothing, and one that handed its work back stays so. */
export function recordEnd({ root }, { issue, ended, outcome }) {
  const { journal, reason } = openJournal(root);
  if (reason) return { ok: false, reason };
  const own = ofIssue(allEvents(root), issue);
  const start = own.findLast(({ event, agent }) => event === AGENT_STARTED && agent === ended);
  const line = readTaskLines(journal, issue).find(isLineOf(ended));
  const role = start?.role ?? (line && agentOf(line).role);
  if (!role) return { ok: false, reason: `No agent ${ended} is recorded on task ${issue}: name the id its start was recorded with.` };
  const last = own.findLast(({ event, agent }) => event === AGENT_ENDED && agent === ended)?.outcome;
  if (last === DONE && outcome !== DONE) return { ok: false, reason: `The agent ${ended} of task ${issue} is recorded as ended with ${DONE}, and that stays: its next pass is a new round.` };
  if (last !== outcome) logEvent(root, AGENT_ENDED, { issue, role, agent: ended, outcome, began: start?.ts ?? beganBy(line) }, journal);
  changeTaskBlocks(journal, issue, (blocks) => blocks.map((lines) => lines.map((held) => (isLineOf(ended)(held) ? endLine(held) : held))));
  return { ok: true, issue, role, agent: ended, outcome };
}
