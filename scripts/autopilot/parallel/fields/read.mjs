// The read of a single select field: its options and every card's value. A missing part throws, so a broken answer never looks like an empty board.

import { graphql } from './graphql.mjs';

export const PAGE = 100;

function readQuery(name) {
  const value = `value:fieldValueByName(name:${JSON.stringify(name)}){... on ProjectV2ItemFieldSingleSelectValue{name optionId}}`;
  return `query($id:ID!,$after:String){rateLimit{remaining resetAt} node(id:$id){... on ProjectV2SingleSelectField{options{id name color description} project{id items(first:${PAGE},after:$after){nodes{id ${value}} pageInfo{hasNextPage endCursor}}}}}}`;
}

function presentIn(fieldName) {
  return (value, part) => {
    if (value === undefined || value === null) throw new Error(`The read of the field ${fieldName} came back without ${part}.`);
    return value;
  };
}

function limitOf(data, present) {
  const limit = present(data.rateLimit, 'rateLimit');
  present(limit.remaining, 'rateLimit.remaining');
  return limit;
}

function itemValue(item, present) {
  if (item.value === undefined) throw new Error(`The read came back without the value of ${item.id}.`);
  if (item.value === null) return null;
  return { name: present(item.value.name, 'a value name'), optionId: present(item.value.optionId, 'a value optionId') };
}

/** Answers with `{options, projectId, limit, pages, items}`; `items` maps a card to `{name, optionId}`, or null when it is empty. */
export function readField(root, field) {
  const query = readQuery(field.name);
  const present = presentIn(field.name);
  const items = new Map();
  let after = null;
  let first = null;
  let pages = 0;
  do {
    const { data } = graphql(root, query, after ? { id: field.id, after } : { id: field.id });
    const node = present(present(data, 'data').node, 'node');
    const project = present(node.project, 'project');
    const page = present(project.items, 'project.items');
    first ??= { options: present(node.options, 'options'), projectId: present(project.id, 'project.id'), limit: limitOf(data, present) };
    for (const item of present(page.nodes, 'items.nodes')) items.set(present(item.id, 'an item id'), itemValue(item, present));
    const { hasNextPage, endCursor } = present(page.pageInfo, 'items.pageInfo');
    after = hasNextPage ? present(endCursor, 'items.pageInfo.endCursor') : null;
    pages += 1;
  } while (after);
  return { ...first, pages, items };
}
