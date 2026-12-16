// A card brought out of the archive of the project, by the GraphQL mutation GitHub offers for it.

import { graphql } from '../fields/graphql.mjs';
import { statusMeta } from './graphql.mjs';
import { reasonOf } from './write.mjs';

const UNARCHIVE = 'mutation($project: ID!, $item: ID!) { unarchiveProjectV2Item(input: {projectId: $project, itemId: $item}) { item { id } } }';

/** Brings the archived card of the opened issue back and marks it so; throws, naming the issue, when GitHub refuses it. */
export function unarchiveCard(root, opened) {
  try {
    const answer = graphql(root, UNARCHIVE, { project: statusMeta(root).projectId, item: opened.card.itemId });
    if (!answer?.data?.unarchiveProjectV2Item) throw new Error(answer?.errors?.[0]?.message ?? 'GitHub answered no item');
  } catch (error) {
    throw new Error(`The card of issue ${opened.number} is archived and was not brought back: ${reasonOf(error)}`);
  }
  opened.card = { ...opened.card, archived: false };
}
