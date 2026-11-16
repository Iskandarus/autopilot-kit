// Which card a free tester takes: one that still needs its group and has no tester of it, half-checked cards first, then in the order they arrived.

import { STATUS } from '../project.mjs';
import { TESTERS_PER_GROUP, qaGroups, groupsOfAgent, groupsOfTestOn } from './groups.mjs';
import { arrivalOf, halfChecked } from './verdicts.mjs';

const testersOn = (cards, group) => cards.filter((card) => card.status === STATUS.test && groupsOfAgent(card.agent).includes(group)).length;

export const placeFree = (cards, group) => testersOn(cards, group) < TESTERS_PER_GROUP;

/** A card in Ready for test, or one in In test that another group is checking, that still needs the group. */
function wantsGroup(card, group) {
  const on = groupsOfAgent(card.agent);
  const open = card.status === STATUS.readytest || (card.status === STATUS.test && on.length > 0);
  return open && groupsOfTestOn(card.testOn).includes(group) && !on.includes(group);
}

function earlier(a, b) {
  if (a.half !== b.half) return a.half ? -1 : 1;
  if (a.arrival !== b.arrival) {
    if (a.arrival === null) return 1;
    if (b.arrival === null) return -1;
    return a.arrival < b.arrival ? -1 : 1;
  }
  return a.card.issue - b.card.issue;
}

/** The cards the group may take, in the order it takes them. */
export function candidates(cards, group, events) {
  return cards
    .filter((card) => wantsGroup(card, group))
    .map((card) => ({ card, half: halfChecked(events, card.issue), arrival: arrivalOf(events, card.issue) }))
    .sort(earlier)
    .map(({ card }) => card);
}

/** The groups with a free place and a card to take. */
export const groupsToStart = (cards) => qaGroups().filter((group) => placeFree(cards, group) && cards.some((card) => wantsGroup(card, group)));
