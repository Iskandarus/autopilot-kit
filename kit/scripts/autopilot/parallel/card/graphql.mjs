// A card the way gh project and the GraphQL API reach it: the read of the issue's card, and the add and edit by the issue's URL, for a card REST does not show.

import { config } from '../../config/active.mjs';
import { gh } from '../../shell.mjs';
import { forget } from '../fields/held-values.mjs';

export const STATUS_FIELD = 'Status';
export const projectNumber = () => String(config().project.number);
export const where = () => [projectNumber(), '--owner', config().project.owner, '--format', 'json'];

/** The GraphQL selection of a card's project that `isOwnProject` judges. */
export const PROJECT_OF_CARD = 'project { number owner { ... on User { login } ... on Organization { login } } }';

const CARD_QUERY = 'query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { issue(number: $number) { projectItems(first: 20, includeArchived: true) { nodes { id isArchived ' + PROJECT_OF_CARD + ' fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } } } } }';

/** True for the project of the configuration, by its number and its owner in any letter case; false when either is not told. */
export function isOwnProject(project) {
  const { number, owner } = config().project;
  return project?.number === number && String(project.owner?.login ?? '').toLowerCase() === String(owner).toLowerCase();
}

let cached = null;

/** The ids of the project and of its Status field, with the options of Status; read once until `forgetStatusMeta`. */
export function statusMeta(root) {
  if (cached) return cached;
  const project = JSON.parse(gh(['project', 'view', ...where()], root));
  const fields = JSON.parse(gh(['project', 'field-list', ...where()], root)).fields;
  const status = fields.find((field) => field.name === STATUS_FIELD);
  if (!status) throw new Error(`Project ${projectNumber()} has no Status field.`);
  cached = { projectId: project.id, fieldId: status.id, options: status.options ?? [] };
  return cached;
}

export const forgetStatusMeta = () => {
  cached = null;
};

/** The issue's card on this project as `{itemId, status, archived}`, or null when it has none; throws when the read fails. */
export function graphqlCardOrThrow(root, number) {
  const [owner, name] = config().repository.split('/');
  const args = ['api', 'graphql', '-F', 'query=@-', '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `number=${Number(number)}`];
  const items = JSON.parse(gh(args, root, CARD_QUERY)).data?.repository?.issue?.projectItems?.nodes;
  if (!Array.isArray(items)) throw new Error(`GitHub did not answer the card of issue ${number}`);
  const card = items.find((item) => isOwnProject(item?.project));
  if (!card) return null;
  return { itemId: card.id, status: card.fieldValueByName?.name ?? '', archived: card.isArchived === true };
}

/** The card as `graphqlCardOrThrow` reads it, or null when the read fails too. */
export function graphqlCard(root, number) {
  try {
    return graphqlCardOrThrow(root, number);
  } catch {
    return null;
  }
}

/** The field of the project called `name` as gh lists it, or null. */
export function findField(root, name) {
  const fields = JSON.parse(gh(['project', 'field-list', ...where()], root)).fields;
  return fields.find((field) => field.name === name) ?? null;
}

const itemOf = (root, issueUrl) => JSON.parse(gh(['project', 'item-add', ...where(), '--url', issueUrl], root)).id;

/** Adds the issue's card and sets its Status to `name`. */
export function setStatusByUrl(root, issueUrl, name) {
  const itemId = itemOf(root, issueUrl);
  const { projectId, fieldId, options } = statusMeta(root);
  const option = options.find((candidate) => candidate.name === name);
  if (!option) throw new Error(`Project ${projectNumber()} has no status "${name}".`);
  gh(['project', 'item-edit', '--id', itemId, '--project-id', projectId, '--field-id', fieldId, '--single-select-option-id', option.id], root);
}

/** Adds the issue's card and sets the option called `optionName` in the field, or clears the field when it is null. */
export function setSelectByUrl(root, issueUrl, fieldName, optionName) {
  const field = findField(root, fieldName);
  if (!field) throw new Error(`Project ${projectNumber()} has no ${fieldName} field.`);
  const option = optionName === null ? null : (field.options ?? []).find((candidate) => candidate.name === optionName);
  if (optionName !== null && !option) throw new Error(`The ${fieldName} field has no option "${optionName}".`);
  const project = JSON.parse(gh(['project', 'view', ...where()], root));
  const itemId = itemOf(root, issueUrl);
  const target = ['project', 'item-edit', '--id', itemId, '--project-id', project.id, '--field-id', field.id];
  gh(option ? [...target, '--single-select-option-id', option.id] : [...target, '--clear'], root);
  if (!option) forget(root, fieldName, itemId);
}

/** The id of the issue's card, added to the project when it has none. */
export const cardIdByUrl = itemOf;
