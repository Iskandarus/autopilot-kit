// A single select field of the board, found by name at run time, set on a card, cleared and read.

import { fieldNamed, readValue } from '../../gh-rest/cards.mjs';
import { findField, cardIdByUrl } from '../card/graphql.mjs';
import { openCard } from '../card/open.mjs';
import { issueView } from '../issues.mjs';
import { reasonOf, writeOption } from '../card/write.mjs';
import { graphql } from './graphql.mjs';

export { findField };

/** Sets the option called `optionName` on the opened card, or clears the field when it is null. */
export const setSelect = (root, opened, fieldName, optionName) => writeOption(root, opened, fieldName, optionName);

/** Opens the issue's card when `opened` is not given; answers `{ok}` or `{ok: false, reason}` and warns with the reason. */
export function trySetSelect(root, number, fieldName, optionName, shownName, opened = openCard(root, number)) {
  try {
    setSelect(root, opened, fieldName, optionName);
    return { ok: true };
  } catch (error) {
    const reason = reasonOf(error);
    console.warn(`Project ${fieldName} "${shownName}" not set: ${reason}`);
    return { ok: false, reason };
  }
}

/** The name of the option the board item holds in the field, or null when it is empty. */
export function readItemSelect(root, itemId, fieldName) {
  const query = `query($id:ID!){node(id:$id){... on ProjectV2Item{value:fieldValueByName(name:${JSON.stringify(fieldName)}){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}`;
  return graphql(root, query, { id: itemId }).data.node.value?.name ?? null;
}

/** The name of the option the issue's card holds in the field, or null when it is empty; the card is opened when `opened` is not given. */
export function readSelect(root, number, fieldName, opened = openCard(root, number)) {
  if (opened.error) throw opened.error;
  if (opened.card && !opened.card.rest) return readItemSelect(root, opened.card.itemId, fieldName);
  if (!opened.card) return readItemSelect(root, cardIdByUrl(root, opened.url ?? issueView(root, number).url), fieldName);
  const { project, id } = opened.card.rest;
  const field = fieldNamed(project, fieldName);
  return field ? readValue(root, project, id, field) : null;
}
