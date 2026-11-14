// The tester groups and how the board names them: the Test on field holds what is left to check, the Agent field who checks it now.

import { NO_AGENT } from '../agent.mjs';
import { QA_GROUPS } from '../qa/folder.mjs';

export { QA_GROUPS };

export const TESTERS_PER_GROUP = 1;

const TEST_ON = { desktop: 'Desktop', mobile: 'Mobile' };
const BOTH_TEST_ON = 'Both';
const NOTHING_LEFT = 'none';
const AGENT_PREFIX = 'qa-';
const BOTH_AGENT = 'qa-both';

const inOrder = (groups) => QA_GROUPS.filter((group) => groups.includes(group));

export function groupsOfTestOn(value) {
  if (value === BOTH_TEST_ON) return [...QA_GROUPS];
  return QA_GROUPS.filter((group) => TEST_ON[group] === value);
}

/** The Test on option for the groups, `none` when nothing is left. */
export function testOnOf(groups) {
  const sorted = inOrder(groups);
  if (sorted.length === QA_GROUPS.length) return BOTH_TEST_ON;
  return sorted.length === 1 ? TEST_ON[sorted[0]] : NOTHING_LEFT;
}

export function groupsOfAgent(value) {
  if (value === BOTH_AGENT) return [...QA_GROUPS];
  return QA_GROUPS.filter((group) => value === `${AGENT_PREFIX}${group}`);
}

/** The Agent option for the testers on a card, `none` when nobody is. */
export function agentOf(groups) {
  const sorted = inOrder(groups);
  if (sorted.length === QA_GROUPS.length) return BOTH_AGENT;
  return sorted.length === 1 ? `${AGENT_PREFIX}${sorted[0]}` : NO_AGENT;
}

export const without = (groups, removed) => groups.filter((group) => !removed.includes(group));

export const shownTestOn = (option) => (option === NOTHING_LEFT ? null : option);
