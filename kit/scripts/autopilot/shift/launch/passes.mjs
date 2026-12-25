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

/** The ids of the agents that write whose start is recorded and whose end is not. */
export function unended(events) {
  const ended = new Set(events.filter(({ event }) => event === AGENT_ENDED).map(({ agent }) => agent));
  return [...new Set(events.filter(isWriters(AGENT_STARTED)).map(({ agent }) => agent))].filter((agent) => !ended.has(agent));
}
