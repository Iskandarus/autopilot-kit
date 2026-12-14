// The task's card on the GitHub Project: its Status follows the lifecycle of the task.

import { config } from '../config/active.mjs';
import { gh } from '../shell.mjs';
import { addOptions } from './fields/options.mjs';

export const STATUS = {
  backlog: 'Backlog',
  todo: 'Todo',
  progress: 'In progress',
  review: 'In review',
  readytest: 'Ready for test',
  test: 'In test',
  owner: 'Waiting for owner',
  blocked: 'Blocked',
  done: 'Done',
  cancelled: 'Cancelled',
};

export const STATUS_FIELD = 'Status';
export const projectNumber = () => String(config().project.number);
const ITEM_LIMIT = '2000';
const CARD_QUERY = 'query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { issue(number: $number) { projectItems(first: 20, includeArchived: true) { nodes { id isArchived project { number } fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } } } } }';
export const where = () => [projectNumber(), '--owner', config().project.owner, '--format', 'json'];

let cached = null;

function meta(root) {
  if (cached) return cached;
  const project = JSON.parse(gh(['project', 'view', ...where()], root));
  const fields = JSON.parse(gh(['project', 'field-list', ...where()], root)).fields;
  const status = fields.find((field) => field.name === STATUS_FIELD);
  if (!status) throw new Error(`Project ${projectNumber()} has no Status field.`);
  cached = { projectId: project.id, fieldId: status.id, options: status.options ?? [] };
  return cached;
}

export function boardItems(root) {
  return JSON.parse(gh(['project', 'item-list', ...where(), '--limit', ITEM_LIMIT], root)).items;
}

export function statusByIssue(root) {
  const statuses = new Map();
  for (const item of boardItems(root)) {
    if (item.content?.type === 'Issue') statuses.set(item.content.number, { itemId: item.id, status: item.status ?? '' });
  }
  return statuses;
}

/** The issue's card on this project as `{itemId, status, archived}`, or null when it has none; throws when the read fails. */
export function readCardOrThrow(root, number) {
  const [owner, name] = config().repository.split('/');
  const args = ['api', 'graphql', '-F', 'query=@-', '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `number=${Number(number)}`];
  const items = JSON.parse(gh(args, root, CARD_QUERY)).data?.repository?.issue?.projectItems?.nodes;
  if (!Array.isArray(items)) throw new Error(`GitHub did not answer the card of issue ${number}`);
  const card = items.find((item) => item?.project?.number === config().project.number);
  if (!card) return null;
  return { itemId: card.id, status: card.fieldValueByName?.name ?? '', archived: card.isArchived === true };
}

/** The card as `readCardOrThrow` reads it, or null when the read fails too. */
export function readCard(root, number) {
  try {
    return readCardOrThrow(root, number);
  } catch {
    return null;
  }
}

export function ensureStatuses(root) {
  cached = null;
  const { fieldId, options } = meta(root);
  const result = addOptions(root, { id: fieldId, name: STATUS_FIELD, options }, Object.values(STATUS));
  cached = null;
  return result;
}

function setItemStatus(root, itemId, name) {
  const { projectId, fieldId, options } = meta(root);
  const option = options.find((candidate) => candidate.name === name);
  if (!option) throw new Error(`Project ${projectNumber()} has no status "${name}".`);
  gh(['project', 'item-edit', '--id', itemId, '--project-id', projectId, '--field-id', fieldId, '--single-select-option-id', option.id], root);
}

export function setStatus(root, issueUrl, name) {
  const item = JSON.parse(gh(['project', 'item-add', ...where(), '--url', issueUrl], root));
  setItemStatus(root, item.id, name);
}

export function trySetStatus(root, issueUrl, name) {
  try {
    setStatus(root, issueUrl, name);
    return true;
  } catch (error) {
    console.warn(`Project status "${name}" not set: ${error.message.split('\n')[0]}`);
    return false;
  }
}
