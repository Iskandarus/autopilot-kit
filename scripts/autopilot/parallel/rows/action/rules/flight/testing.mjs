// The rules of a row in Ready for test and in In test, in their order: the first that answers decides. One tester of a group works at a time, so one row alone is given to each.

import { NO_AGENT } from '../../../../agent.mjs';
import { groupsOfAgent, groupsOfTestOn } from '../../../../testing/groups.mjs';
import { groupsToStart, placeFree } from '../../../../testing/picker.mjs';
import { standingOf } from '../../../../testing/verdicts.mjs';
import { reopen, testBy, toLead, waitFor } from '../../names.mjs';
import { groupsOfWritten } from '../shared.mjs';
import { HELD, UNREADABLE, torn, unfitWorktree } from './agents.mjs';
import { hasTester, oddTestOn, unreadCard } from './need.mjs';
import { notPushed } from './review.mjs';

const wantedBy = ({ card }) => groupsOfTestOn(card().testOn);

const nothingToTest = (task) => (wantedBy(task).length === 0 ? toLead('Test on is empty, so no tester takes it') : null);

function noTester(task) {
  const lacking = wantedBy(task).filter((group) => !hasTester(group));
  return lacking.length > 0 ? toLead(`Test on names ${lacking.join(', ')}, and the project has no such tester`) : null;
}

/** Why the place of the group is taken: a card in In test, a tester not ended in the run journal, or a row above given to it; null when it is free. */
function takenBy(group, { journal }, { cards, testers }) {
  if (!placeFree(cards(), group)) return `a tester of ${group} is on another card`;
  const atWork = journal.everyAgent.find(({ role }) => groupsOfWritten(role).includes(group));
  if (atWork) return `the tester ${atWork.id} of ${group} is not ended in the run journal, under ${atWork.issue}`;
  return testers.has(group) ? `the tester of ${group} starts for ${testers.get(group)}` : null;
}

function toTester(task, taken) {
  const wanted = wantedBy(task);
  const free = groupsToStart(taken.cards()).filter((group) => wanted.includes(group) && !takenBy(group, task, taken));
  if (free.length === 0) return null;
  for (const group of free) taken.testers.set(group, task.row.issue);
  return testBy(free, `Test on names ${free.join(', ')} and its place is free`);
}

function placesTaken(task, taken) {
  const wanted = wantedBy(task);
  const reasons = wanted.map((group) => takenBy(group, task, taken));
  return reasons.every(Boolean) ? waitFor(wanted.join(', '), reasons.join('; ')) : null;
}

const notTakable = ({ card }) => toLead(`no tester takes it: its Agent is ${card().agent ?? NO_AGENT} and its Test on ${card().testOn}`);

export const READY_FOR_TEST = [
  ...UNREADABLE, ...HELD, torn, unfitWorktree, notPushed, unreadCard, oddTestOn, nothingToTest, noTester, toTester, placesTaken, notTakable,
];

function testerOn({ card }) {
  const groups = groupsOfAgent(card().agent);
  return groups.length > 0 ? waitFor(groups.join(', '), `the tester of ${groups.join(', ')} is on it`) : null;
}

const otherAgent = ({ card }) => (card().agent ? toLead(`its Agent is ${card().agent}, which is no tester`) : null);

function toReopen({ root, row, card, own }) {
  const { failed } = standingOf(root, row.issue, { testOn: card().testOn, events: own() });
  return failed.length > 0 ? reopen(`${failed.join(', ')} failed it and no tester is on it`) : null;
}

const nobodyOn = () => toLead('no tester is on it and no fail of a tester counts');

export const IN_TEST = [...UNREADABLE, ...HELD, unreadCard, testerOn, torn, otherAgent, toReopen, nobodyOn];
