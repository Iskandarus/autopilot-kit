// A card opened once for a step: through REST when GitHub shows it there and it is not archived, else as the GraphQL read of the issue's card tells it.
// An opened card is `{number, card, url}` or, when REST could not be asked, `{number, error, url}`; `card` is null for an issue with no card, and `url` is the issue's URL when the step knows it.

import { fieldNamed, findCard, readProject, readValue } from '../../gh-rest/cards.mjs';
import { STATUS_FIELD, graphqlCard, graphqlCardOrThrow, projectNumber } from './graphql.mjs';

function restCard(root, number) {
  const project = readProject(root);
  if (!project) return null;
  const item = findCard(root, project, number);
  if (!item || item.archived_at) return null;
  return { number: Number(number), itemId: item.node_id, archived: false, rest: { project, id: item.id } };
}

/** Opens the issue's card; never throws. A REST call that failed leaves `error`, a GraphQL read that failed leaves no card, as the old read did. */
export function openCard(root, number, url) {
  try {
    const card = restCard(root, number);
    if (card) return { number, card, url };
  } catch (error) {
    return { number, error, url };
  }
  return { number, card: graphqlCard(root, number), url };
}

/** The issue's card, or null when it has none; throws when it cannot be read. */
export function openCardOrThrow(root, number) {
  return restCard(root, number) ?? graphqlCardOrThrow(root, number);
}

/** The name of the column the card stands in, or '' when it has none; reads it by REST once for a card opened there. */
export function columnOf(root, card) {
  if (card.status !== undefined) return card.status;
  const field = fieldNamed(card.rest.project, STATUS_FIELD);
  if (!field) throw new Error(`Project ${projectNumber()} has no Status field.`);
  card.status = readValue(root, card.rest.project, card.rest.id, field) ?? '';
  return card.status;
}

/** The issue's card with its column, or null when it has none; throws when it cannot be read. */
export function readCardOrThrow(root, number) {
  const card = openCardOrThrow(root, number);
  if (card) columnOf(root, card);
  return card;
}

/** The card as `readCardOrThrow` reads it, or null when the read fails too. */
export function readCard(root, number) {
  try {
    return readCardOrThrow(root, number);
  } catch {
    return null;
  }
}
