// The tester groups and how the board names them: the Test on field holds what is left to check, the Agent field who checks it now.

import { NO_AGENT } from '../agent.mjs';
import { config } from '../../config/active.mjs';
import { DEVICE_GROUPS, qaGroups } from '../qa/folder.mjs';

export { DEVICE_GROUPS, qaGroups };

export const TESTERS_PER_GROUP = 1;

const TEST_ON = { desktop: 'Desktop', mobile: 'Mobile', browser: 'Browser' };
const BOTH_TEST_ON = 'Both';
const NOTHING_LEFT = 'none';
const AGENT_PREFIX = 'qa-';
const BOTH_AGENT = 'qa-both';

const inOrder = (groups) => qaGroups().filter((group) => groups.includes(group));

const isBoth = (groups) => groups.length === DEVICE_GROUPS.length && DEVICE_GROUPS.every((group) => groups.includes(group));

const agentName = (group) => config().testers[group]?.agent ?? `${AGENT_PREFIX}${group}`;

export function groupsOfTestOn(value) {
  if (value === BOTH_TEST_ON) return [...DEVICE_GROUPS];
  return qaGroups().filter((group) => TEST_ON[group] === value);
}

/** The Test on option for the groups, `none` when nothing is left. */
export function testOnOf(groups) {
  const sorted = inOrder(groups);
  if (isBoth(sorted)) return BOTH_TEST_ON;
  return sorted.length === 1 ? TEST_ON[sorted[0]] : NOTHING_LEFT;
}

export function groupsOfAgent(value) {
  if (value === BOTH_AGENT) return [...DEVICE_GROUPS];
  return qaGroups().filter((group) => value === agentName(group));
}

/** The Agent option for the testers on a card, `none` when nobody is. */
export function agentOf(groups) {
  const sorted = inOrder(groups);
  if (isBoth(sorted)) return BOTH_AGENT;
  return sorted.length === 1 ? agentName(sorted[0]) : NO_AGENT;
}

export const without = (groups, removed) => groups.filter((group) => !removed.includes(group));

export const shownTestOn = (option) => (option === NOTHING_LEFT ? null : option);
