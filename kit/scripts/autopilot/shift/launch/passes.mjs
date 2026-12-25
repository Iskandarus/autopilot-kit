// The passes of a task as its events tell them: the launches, starts and ends of the agents that write, and which of its rounds is still to be used.

import { config } from '../../config/active.mjs';
import { REVIEWER, TEST_DESIGNER } from '../../parallel/rows/action/names.mjs';
import { run } from '../../shell.mjs';

export const LAUNCHED = 'launch';
export const AGENT_STARTED = 'launch_started';
export const AGENT_ENDED = 'launch_ended';

export const DONE = 'done';
export const OUTCOMES = [DONE, 'cases', 'cut'];

const SHOWS_HAND_BACK = ['test_queue', 'test_take', 'qa', 'ready'];

export const EXPLORE = 'Explore';

const BOTH_TESTERS = 'qa-both';

export const isTester = (name) => name === BOTH_TESTERS || Object.values(config().testers).some(({ agent }) => agent === name);

/** Whether the passes of the agent the first word of `role` names are counted: every one but the reviewer's, the test designer's, a tester's and those of Explore. */
export function writes(role) {
  const [name] = String(role).split(/\s+/);
  return ![REVIEWER, TEST_DESIGNER, EXPLORE].includes(name) && !isTester(name);
}

export const isWriters = (name) => (event) => event.event === name && writes(event.role);

/** Whether a launch of an agent that writes is recorded, so its starts tell which round was used. */
export const hasLaunch = (events) => events.some(isWriters(LAUNCHED));

/** The commit the local branch stands at, or null when it cannot be read. */
export function branchHead(root, branch) {
  const found = run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: root });
  return (found.ok && found.stdout.trim()) || null;
}

const hasMoved = (root, { branch, head }) => !head || branchHead(root, branch) !== head;

/** Whether the agent of the end `ended` began before the round at `at`: by its start among `events`, else by the time its end holds, and false when neither tells. */
function beganBefore(events, at, { agent, began }) {
  if (at === -1) return false;
  const start = events.findLastIndex((event) => event.event === AGENT_STARTED && event.agent === agent);
  return start === -1 ? Date.parse(began) < Date.parse(events[at].ts) : start < at;
}

/** Whether something shows that the agent of the end `ended` began after the event at `at`: its start among `events`, else the time its end holds. */
function beganSince(events, at, { agent, began }) {
  if (at === -1) return true;
  const start = events.findLastIndex((event) => event.event === AGENT_STARTED && event.agent === agent);
  return start === -1 ? Date.parse(began) >= Date.parse(events[at].ts) : start > at;
}

/** The last pass of a task by its own `events`: its last `round` or null, whether that round `waits` for its agent, and whether the work was handed back since, so the next pass is a new round (`spent`). */
export function lastPass(root, events) {
  const at = events.findLastIndex(({ event }) => event === 'round');
  const after = events.slice(at + 1);
  const start = after.findLastIndex(isWriters(AGENT_STARTED));
  const since = after.slice(start + 1);
  const spent = after.some((event) => isWriters(AGENT_ENDED)(event) && event.outcome === DONE && !beganBefore(events, at, event))
    || since.some(({ event }) => SHOWS_HAND_BACK.includes(event))
    || since.filter(isWriters(LAUNCHED)).some((launch) => hasMoved(root, launch));
  return { round: at === -1 ? null : events[at], waits: at !== -1 && start === -1 && !spent, spent };
}

/** The starts whose agent has no recorded end, the last of each agent. */
export function startsNotEnded(events) {
  const ended = new Set(events.filter(({ event }) => event === AGENT_ENDED).map(({ agent }) => agent));
  const starts = new Map(events.filter(({ event }) => event === AGENT_STARTED).map((start) => [start.agent, start]));
  return [...starts.values()].filter(({ agent }) => !ended.has(agent));
}

/** The ids of the agents that write whose start is recorded and whose end is not. */
export const unended = (events) => startsNotEnded(events).filter(({ role }) => writes(role)).map(({ agent }) => agent);

/** The launches that wait for their agent among the `events` of a task: the last launch or start of the agents that write, and of each other role, when it is a launch. */
export function waitingLaunches(events) {
  const last = new Map(events.filter(({ event }) => [LAUNCHED, AGENT_STARTED].includes(event)).map((event) => [writes(event.role) ? null : event.role, event]));
  return [...last.values()].filter(({ event }) => event === LAUNCHED);
}

/** The last agent that writes started or ended since the last `begin` or `round` of a task, as `{agent, outcome}`, `outcome` null when none is recorded, or `{agent, unplaced: true}` for one ended since that nothing shows to have begun since; one that began before the last round is the hand-back that round answers, so it is left out; null when there is none. */
export function lastAgent(events) {
  const round = events.findLastIndex(({ event }) => event === 'round');
  const mark = events.findLastIndex(({ event }) => event === 'round' || event === 'begin');
  const since = events.slice(mark + 1).filter((event) => isWriters(AGENT_STARTED)(event) || (isWriters(AGENT_ENDED)(event) && !beganBefore(events, round, event)));
  const last = since.at(-1);
  if (!last) return null;
  const { agent } = last;
  if (last.event === AGENT_ENDED && !beganSince(events, mark, last)) return { agent, unplaced: true };
  return { agent, outcome: events.findLast((event) => event.event === AGENT_ENDED && event.agent === agent)?.outcome ?? null };
}
