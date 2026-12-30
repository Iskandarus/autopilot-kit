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

const ALIAS = /^i\d+$/;

/** Whether an answer that failed may have lost the parent of the issue under `alias`: one of its `errors` names that parent or the whole issue, or names no issue at all. */
function mayLoseParent({ failure, errors }, alias) {
  if (!failure) return false;
  const reaches = (error) => {
    const [top, issue, field = 'parent'] = Array.isArray(error?.path) ? error.path : [];
    return top !== 'repository' || !ALIAS.test(issue) || (issue === alias && field === 'parent');
  };
  return errors.length === 0 || errors.some(reaches);
}

/** The parent of an issue as `{number, repository}` or null, undefined when the answer may have lost it or does not hold it whole. */
function parentOf({ parent }, answer, alias) {
  const link = parent ? linkOf(parent) : null;
  const isWhole = link ? !answer.failure || link.repository !== null : !mayLoseParent(answer, alias);
  return isWhole ? link : undefined;
}

function entryOf(issue, answer, alias) {
  const partial = Boolean(answer.failure);
  return { open: issue.state === 'OPEN', labels: (issue.labels?.nodes ?? []).map((label) => label.name), body: issue.body ?? '', author: issue.author?.login ?? null, association: issue.authorAssociation ?? null, parent: parentOf(issue, answer, alias), edit: partial ? undefined : editOf(issue), card: cardOf(issue.projectItems?.nodes ?? []) };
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
  const answer = graphqlPartial(root, queryOf(numbers), { owner, name });
  const { data, failure } = answer;
  const repository = data?.repository;
  if (!repository || typeof repository !== 'object') throw new Error(`gh api graphql failed: ${failure ?? 'the answer holds no repository'}`);
  numbers.forEach((number, index) => {
    const alias = `i${index}`;
    const issue = repository[alias];
    if (issue && (!failure || isComplete(issue))) issues.set(Number(number), entryOf(issue, answer, alias));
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
