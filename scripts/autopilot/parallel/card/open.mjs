// A card opened once for a step: through REST when GitHub shows it there and it is not archived, else as the GraphQL read of the issue's card tells it.
// An opened card is `{number, card, url}` or, when REST could not be asked, `{number, error, url}`; `card` is null for an issue with no card, and `url` is the issue's URL when the step knows it.

import { fieldNamed, findCard, readProject, readValue, readValues } from '../../gh-rest/cards.mjs';
import { STATUS_FIELD, graphqlCard, graphqlCardOrThrow, projectNumber } from './graphql.mjs';

function restItem(root, number) {
  const project = readProject(root);
  const item = project ? findCard(root, project, number) : null;
  return item ? { project, item } : null;
}

const cardOf = ({ project, item }) => ({ itemId: item.node_id, archived: Boolean(item.archived_at), rest: { project, id: item.id } });

function restCard(root, number) {
  const found = restItem(root, number);
  return found && !found.item.archived_at ? cardOf(found) : null;
}

/** Opens the issue's card; never throws. A REST call that failed leaves `error`, a GraphQL read that failed leaves no card, or with `archivedByRest` the archived card REST showed. */
export function openCard(root, number, url, { archivedByRest = false } = {}) {
  let found;
  try {
    found = restItem(root, number);
  } catch (error) {
    return { number, error, url };
  }
  if (found && !found.item.archived_at) return { number, card: cardOf(found), url };
  return { number, card: graphqlCard(root, number) ?? (archivedByRest && found ? cardOf(found) : null), url };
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

/** The options an issue's card holds in the fields called `names` as `{archived, itemId, values}` from one read through REST, or null when REST does not show the card; the project is the one `readProject` gave, or null. */
export function readRestValues(root, project, number, names) {
  const item = project ? findCard(root, project, number) : null;
  if (!item) return null;
  const fields = names.map((name) => ({ name, field: fieldNamed(project, name) }));
  if (!fields.find(({ name, field }) => name === STATUS_FIELD && field)) throw new Error(`Project ${projectNumber()} has no ${STATUS_FIELD} field.`);
  const held = readValues(root, project, item.id, fields.flatMap(({ field }) => (field ? [field] : [])));
  return { archived: Boolean(item.archived_at), itemId: item.node_id, values: Object.fromEntries(fields.map(({ name, field }) => [name, field ? held.get(field.id) : null])) };
}
