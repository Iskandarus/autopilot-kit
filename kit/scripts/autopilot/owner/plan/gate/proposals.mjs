// The plan cards sent from here as the run state keeps them, each with the hashes of what it showed: under `planProposals` one that waits for the owner, under `planDeclines` one the owner declined; a plan has at most one of them. `planCardsOut` names the plans with a card sent, or being sent, whose content is not kept here.

import { openState, updateState } from '../../../service/state.mjs';

const PROPOSED = 'planProposals';
const DECLINED = 'planDeclines';
const OUT = 'planCardsOut';

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const cardsIn = (data, key) => (isEntry(data[key]) ? data[key] : {});

const cardIn = (data, key, plan) => (isEntry(cardsIn(data, key)[String(plan)]) ? cardsIn(data, key)[String(plan)] : null);

function put(data, key, plan, card) {
  data[key] = { ...cardsIn(data, key), [String(plan)]: card };
}

function drop(data, key, plan) {
  const rest = { ...cardsIn(data, key) };
  delete rest[String(plan)];
  if (Object.keys(rest).length > 0) data[key] = rest;
  else delete data[key];
}

const change = (context, action) => updateState(context.stateDir, action, context.stateLock);

/** Keeps `proposal`, `{version, plan, tasks, olderDecline}`, as the card of `plan` that waits for the owner, in place of any other; `olderDecline` is the event id of the newest Not yet on a card before it, when one was still to be taken. */
export const keepProposal = (context, plan, proposal) => change(context, (data) => {
  put(data, PROPOSED, plan, proposal);
  drop(data, DECLINED, plan);
  drop(data, OUT, plan);
});

/** Whether a card of `plan` sent from here before, a declined one too, may have a press still to be taken. */
export function hasCardOut(context, plan) {
  const { data } = openState(context.stateDir, context.stateLock);
  return [PROPOSED, DECLINED, OUT].some((key) => cardIn(data, key, plan) !== null);
}

/** Forgets what the waiting card of `plan` showed and marks the plan as having a card out, before the next one is sent. */
export const forgetProposal = (context, plan) => change(context, (data) => {
  put(data, OUT, plan, {});
  drop(data, PROPOSED, plan);
});

/** Forgets the card of `plan`, waiting or declined, but for that one just sent is out. */
export const forgetSentCard = (context, plan) => change(context, (data) => {
  put(data, OUT, plan, {});
  drop(data, PROPOSED, plan);
  drop(data, DECLINED, plan);
});

/** Forgets every card of `plan`. */
export const forgetCard = (context, plan) => change(context, (data) => {
  for (const key of [PROPOSED, DECLINED, OUT]) drop(data, key, plan);
});

/** Forgets that the owner declined `plan`; writes nothing when no such card is kept. */
export function forgetDecline(context, plan) {
  if (cardIn(openState(context.stateDir, context.stateLock).data, DECLINED, plan)) change(context, (data) => drop(data, DECLINED, plan));
}

/** Keeps the waiting card of `plan` as declined by the event `id` and answers true, or false for a press on a card before it; one declined before stays when none waits. */
export const declineProposal = (context, plan, id) => change(context, (data) => {
  const card = cardIn(data, PROPOSED, plan);
  if (card && id <= card.olderDecline) return false;
  if (card) put(data, DECLINED, plan, card);
  drop(data, PROPOSED, plan);
  return true;
});

/** The card of `plan` that waits for the owner, or null. */
export const proposalOf = (context, plan) => cardIn(openState(context.stateDir, context.stateLock).data, PROPOSED, plan);

/** A reader of the cards as they are kept now: `{state, card}` of a plan, the state `proposed` or `declined`, or null. */
export function cardsKept(context) {
  const { data } = openState(context.stateDir, context.stateLock);
  return (plan) => {
    const proposed = cardIn(data, PROPOSED, plan);
    if (proposed) return { state: 'proposed', card: proposed };
    const declined = cardIn(data, DECLINED, plan);
    return declined && { state: 'declined', card: declined };
  };
}
