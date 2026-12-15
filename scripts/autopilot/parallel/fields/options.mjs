// Adds options to a single select field. A rewrite of the options drops the value of every card, so the values go to disk first, and they leave the disk only when a read shows them in place.

import { gh } from '../../shell.mjs';
import { boardItems, where } from '../project.mjs';
import { resetAtText } from '../graphql-limit/local-time.mjs';
import { graphql, graphqlPartial } from './graphql.mjs';
import { heldFile, hold, readHeld, release } from './held-values.mjs';
import { readField } from './read.mjs';

const BATCH = 50;
const READS_OF_A_REWRITE = 3;
const REWRITE_ITSELF = 1;

const NO_CARDS = 'the read shows no cards on the board, which cannot be told from a broken read';
const NO_VALUES = 'the read shows no value on any card while the item list shows values, so the read cannot be trusted';
const NOT_IN_PLACE = 'the read after the restore does not show these values in place yet';
const OPTION_GONE = 'an option these values name is gone from the field';
const NOT_CONFIRMED = 'the API did not confirm every write of the batch';

const REWRITE = 'mutation($f:ID!,$o:[ProjectV2SingleSelectFieldOptionInput!]!){updateProjectV2Field(input:{fieldId:$f,singleSelectOptions:$o}){projectV2Field{... on ProjectV2SingleSelectField{id}}}}';

function setValues(root, { projectId, fieldId }, entries) {
  const declared = entries.map((_, index) => `$i${index}:ID!,$o${index}:String!`).join(',');
  const writes = entries.map((_, index) => `r${index}:updateProjectV2ItemFieldValue(input:{projectId:$p,fieldId:$f,itemId:$i${index},value:{singleSelectOptionId:$o${index}}}){clientMutationId}`).join(' ');
  const variables = { p: projectId, f: fieldId };
  entries.forEach(([itemId, optionId], index) => {
    variables[`i${index}`] = itemId;
    variables[`o${index}`] = optionId;
  });
  const { data, failure } = graphqlPartial(root, `mutation($p:ID!,$f:ID!,${declared}){${writes}}`, variables);
  const done = entries.filter((_, index) => data[`r${index}`]).map(([itemId]) => itemId);
  return { done, failure: failure ?? (done.length < entries.length ? NOT_CONFIRMED : null) };
}

/** Writes the entries, halving the batch each time the API refuses one; answers with the size that worked, or why even one card failed. */
function writeInBatches(root, target, entries, firstSize) {
  let pending = entries;
  let size = firstSize;
  while (pending.length > 0) {
    const batch = pending.slice(0, size);
    const { done, failure } = setValues(root, target, batch);
    pending = pending.filter(([itemId]) => !done.includes(itemId));
    if (failure && batch.length === 1) return { size, failure };
    if (failure) size = Math.floor(batch.length / 2);
  }
  return { size, failure: null };
}

function sortHeld(read, held) {
  const idsByName = new Map(read.options.map((option) => [option.name, option.id]));
  const currentIds = new Set(idsByName.values());
  const left = {};
  const owed = [];
  for (const [itemId, name] of Object.entries(held)) {
    if (!read.items.has(itemId) || currentIds.has(read.items.get(itemId)?.optionId)) continue;
    left[itemId] = name;
    if (idsByName.has(name)) owed.push([itemId, idsByName.get(name)]);
  }
  return { left, owed };
}

function settleHeld(root, field, held, batch) {
  const read = readField(root, field);
  if (read.items.size === 0) return { left: held, reason: NO_CARDS };
  const { left, owed } = sortHeld(read, held);
  if (owed.length === 0) return { left, reason: OPTION_GONE };
  const { failure } = writeInBatches(root, { projectId: read.projectId, fieldId: field.id }, owed, batch);
  if (failure) return { left, reason: failure };
  const check = readField(root, field);
  if (check.items.size === 0) return { left, reason: NO_CARDS };
  const after = sortHeld(check, left);
  return { left: after.left, reason: after.owed.length > 0 ? NOT_IN_PLACE : OPTION_GONE };
}

/** Puts held values back on the cards that do not show them; null once a read shows every one in place, or what still waits. */
export function finishHeld(root, field, batch = BATCH) {
  const held = readHeld(root, field.name);
  if (!held) return null;
  const { left, reason } = settleHeld(root, field, held, batch);
  const count = Object.keys(left).length;
  if (count === 0) {
    release(root, field.name);
    return null;
  }
  hold(root, field.name, left);
  return { field: field.name, left: count, file: heldFile(root, field.name), reason };
}

function withMissing(existing, wanted, descriptions) {
  const result = [...existing];
  const has = (name) => result.some((option) => option.name === name);
  for (const [index, name] of wanted.entries()) {
    if (has(name)) continue;
    const previous = wanted.slice(0, index).filter(has).at(-1);
    const at = previous ? result.findIndex((option) => option.name === previous) + 1 : 0;
    result.splice(at, 0, { name, color: 'GRAY', description: descriptions[name] ?? '' });
  }
  return result;
}

function pointsNeeded(values, pages) {
  return values + Math.min(values, BATCH) + READS_OF_A_REWRITE * pages + REWRITE_ITSELF;
}

function refusal(root, field, read, values) {
  const needed = pointsNeeded(values, read.pages);
  if (read.limit.remaining < needed) return `the GraphQL limit has ${read.limit.remaining} points left and the rewrite needs ${needed}; it resets at ${resetAtText(read.limit.resetAt)}`;
  if (values > 0) return null;
  const key = field.name.toLowerCase();
  if (!boardItems(root).some((item) => item[key])) return null;
  return read.items.size === 0 ? NO_CARDS : NO_VALUES;
}

function proveWritable(root, target, cards) {
  const { size, failure } = writeInBatches(root, target, cards.slice(0, BATCH).map(([itemId, value]) => [itemId, value.optionId]), BATCH);
  if (failure) throw new Error(failure);
  return size;
}

const CREATE = 'mutation($p:ID!,$n:String!,$o:[ProjectV2SingleSelectFieldOptionInput!]!){createProjectV2Field(input:{projectId:$p,dataType:SINGLE_SELECT,name:$n,singleSelectOptions:$o}){projectV2Field{... on ProjectV2SingleSelectField{id}}}}';

/** Creates a single select field whose options are `names`, each with its text from `descriptions`. */
export function createSelectField(root, name, names, descriptions) {
  const project = JSON.parse(gh(['project', 'view', ...where()], root));
  const options = names.map((option) => ({ name: option, color: 'GRAY', description: descriptions[option] ?? '' }));
  graphql(root, CREATE, { p: project.id, n: name, o: options });
}

/** `field` is `{id, name, options}`; answers with the names added, what waits on disk, and why nothing was rewritten. */
export function addOptions(root, field, wanted, descriptions = {}) {
  const waiting = finishHeld(root, field);
  if (waiting) return { added: [], waiting, refused: null };
  const nothing = { added: [], waiting: null, refused: null };
  if (wanted.every((name) => field.options.some((option) => option.name === name))) return nothing;
  const read = readField(root, field);
  const next = withMissing(read.options, wanted, descriptions);
  const added = next.filter((option) => !read.options.includes(option)).map((option) => option.name);
  if (added.length === 0) return nothing;
  const cards = [...read.items].filter(([, value]) => value);
  const refused = refusal(root, field, read, cards.length);
  if (refused) return { ...nothing, refused };
  let batch = BATCH;
  if (cards.length > 0) {
    batch = proveWritable(root, { projectId: read.projectId, fieldId: field.id }, cards);
    hold(root, field.name, Object.fromEntries(cards.map(([itemId, value]) => [itemId, value.name])));
  }
  graphql(root, REWRITE, { f: field.id, o: next.map(({ name, color, description }) => ({ name, color, description: description ?? '' })) });
  return { ...nothing, added, waiting: finishHeld(root, field, batch) };
}
