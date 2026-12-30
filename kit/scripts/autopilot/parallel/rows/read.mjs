// The issues of the roadmap rows with their cards on this project, read in batched GraphQL queries of one alias per issue.

import { AGENT_FIELD } from '../agent.mjs';
import { config } from '../../config/active.mjs';
import { graphqlPartial } from '../fields/graphql.mjs';
import { TEST_ON_FIELD } from '../fields/test-on.mjs';
import { issueRead } from '../issues.mjs';
import { EDIT_FIELDS, editOf } from '../../issues/release.mjs';
import { linkOf } from '../links/children.mjs';
import { PROJECT_OF_CARD, graphqlCardOrThrow, isOwnProject } from '../card/graphql.mjs';
import { STATUS_FIELD } from '../project.mjs';

const BATCH_SIZE = 50;

const value = (alias, field) => `${alias}: fieldValueByName(name: ${JSON.stringify(field)}) { ... on ProjectV2ItemFieldSingleSelectValue { name } }`;
const CARD = `id isArchived ${PROJECT_OF_CARD} ${value('status', STATUS_FIELD)} ${value('agent', AGENT_FIELD)} ${value('testOn', TEST_ON_FIELD)}`;
const ISSUE = `state body author { login } authorAssociation parent { number repository { nameWithOwner } } ${EDIT_FIELDS} labels(first: 100) { nodes { name } } projectItems(first: 20, includeArchived: true) { nodes { ${CARD} } }`;

const queryOf = (numbers) => `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${numbers.map((number, index) => `i${index}: issue(number: ${Number(number)}) { ${ISSUE} }`).join(' ')} } }`;

function cardOf(nodes) {
  const card = nodes.find((item) => isOwnProject(item?.project));
  if (!card) return null;
  return { itemId: card.id, status: card.status?.name ?? '', agent: card.agent?.name ?? null, testOn: card.testOn?.name ?? null, archived: card.isArchived === true };
}

/** The parent of an issue as `{number, repository}` or null, undefined when an answer with an error does not hold it whole. */
function parentOf({ parent }, partial) {
  const link = parent ? linkOf(parent) : null;
  return partial && !link?.repository ? undefined : link;
}

function entryOf(issue, partial) {
  return { open: issue.state === 'OPEN', labels: (issue.labels?.nodes ?? []).map((label) => label.name), body: issue.body ?? '', author: issue.author?.login ?? null, association: issue.authorAssociation ?? null, parent: parentOf(issue, partial), edit: partial ? undefined : editOf(issue), card: cardOf(issue.projectItems?.nodes ?? []) };
}

/** Whether an answer with an error holds this project's card of an issue with its status, or, with no such card, every card it names. */
function hasCardsRead(nodes) {
  if (!Array.isArray(nodes)) return false;
  const card = nodes.find((item) => isOwnProject(item?.project));
  return card ? typeof card.status?.name === 'string' : nodes.every((item) => item?.project);
}

const isComplete = (issue) => typeof issue.state === 'string' && Array.isArray(issue.labels?.nodes) && hasCardsRead(issue.projectItems?.nodes);

function readBatch(root, numbers, issues) {
  const [owner, name] = config().repository.split('/');
  const { data, failure } = graphqlPartial(root, queryOf(numbers), { owner, name });
  const repository = data?.repository;
  if (!repository || typeof repository !== 'object') throw new Error(`gh api graphql failed: ${failure ?? 'the answer holds no repository'}`);
  numbers.forEach((number, index) => {
    const issue = repository[`i${index}`];
    if (issue && (!failure || isComplete(issue))) issues.set(Number(number), entryOf(issue, Boolean(failure)));
  });
}

/** Reads the rows' issues as `{issues}`, a map by number without the ones that did not resolve or came back incomplete with an error, or `{refusal}` when a batch is refused. */
export function readRows(root, rows) {
  const numbers = [...new Set(rows.map((row) => Number(row.issue)))];
  const issues = new Map();
  try {
    for (let start = 0; start < numbers.length; start += BATCH_SIZE) readBatch(root, numbers.slice(start, start + BATCH_SIZE), issues);
    return { issues, alone: new Map(), refusal: null };
  } catch (error) {
    return { issues: null, alone: new Map(), refusal: error };
  }
}

function cardAlone(root, number) {
  try {
    return { card: graphqlCardOrThrow(root, number) };
  } catch {
    return { card: null, cardUnread: true };
  }
}

/** The row's issue from the read, or read on its own and kept in `alone` of the read, with `cardUnread` when its card could not be read, when the batch was refused or did not resolve it; throws when the read of the issue fails. */
export function rowIssue(root, read, number) {
  const found = read.issues?.get(Number(number));
  if (found) return found;
  const { open, labels, author, association, body } = issueRead(root, number);
  const { card, ...unread } = read.issues ? cardAlone(root, number) : { card: null };
  read.alone?.set(Number(number), { labels, author, association, body, ...unread });
  return { open, labels, author, association, body: null, card };
}

/** The body of the row's issue from the read, or null when it holds none. */
export const bodyFromRead = (read, number) => read?.issues?.get(Number(number))?.body ?? null;

/** What was read of the row's issue, with its body, in the batch or on its own; undefined when neither read it. */
export const readIssue = (read, number) => read?.issues?.get(Number(number)) ?? read?.alone?.get(Number(number));
