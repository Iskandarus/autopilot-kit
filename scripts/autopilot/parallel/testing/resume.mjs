// What next does for the testers: puts back in Ready for test a card in In test that no tester of this session took, and names the groups with a free place and a card to take.

import { AGENT_FIELD } from '../agent.mjs';
import { isHeld } from '../fields/held-values.mjs';
import { TEST_ON_FIELD } from '../fields/test-on.mjs';
import { STATUS, STATUS_FIELD } from '../project.mjs';
import { setCard, testCardsOfRows, toReview } from './cards.mjs';
import { testOnOf } from './groups.mjs';
import { groupsToStart } from './picker.mjs';
import { allEvents, latestTake, sessionStartOf, standingOf } from './verdicts.mjs';

const FIELDS = [STATUS_FIELD, AGENT_FIELD, TEST_ON_FIELD];

/** A card left in In test goes back with what is left, or on to In review when nothing is; one with a failure waits for the Lead's triage. */
async function putBack(context, card, events) {
  const standing = standingOf(context.root, card.issue, { testOn: card.testOn, events });
  if (standing.failed.length > 0 || standing.needs.length === 0) return null;
  if (standing.left.length > 0) {
    const testOn = testOnOf(standing.left);
    await setCard(context, card.issue, { step: 'readytest', testOn });
    Object.assign(card, { status: STATUS.readytest, agent: null, testOn });
    return { issue: card.issue, status: 'readytest', testOn };
  }
  const { done } = await toReview(context, card.issue, standing.task);
  Object.assign(card, { status: STATUS.review, agent: done.agent, testOn: null });
  return { issue: card.issue, status: 'review', testOn: null };
}

const TESTING_ROWS = ['readytest', 'test'];

/** The testers' part of next, from the roadmap rows given and the batched read of their issues; nothing when no row is in Ready for test or In test or the read was refused. */
export async function testersOfNext(context, rows, read) {
  if (!rows.some((row) => TESTING_ROWS.includes(row.status))) return {};
  if (FIELDS.some((field) => isHeld(context.root, field))) return {};
  if (!read.issues) return {};
  const cards = testCardsOfRows(read, rows);
  const events = allEvents(context.root);
  const start = sessionStartOf(events);
  const requeued = [];
  for (const card of cards.filter((candidate) => candidate.status === STATUS.test)) {
    const take = latestTake(events, card.issue);
    if (!start || (take && take.ts >= start)) continue;
    const put = await putBack(context, card, events);
    if (put) requeued.push(put);
  }
  const groups = groupsToStart(cards);
  return { ...(requeued.length > 0 ? { requeued } : {}), ...(groups.length > 0 ? { testersToStart: groups } : {}) };
}
