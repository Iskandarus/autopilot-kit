// The cards of the project of the configuration through the REST API of Projects: its fields, the card of an issue, the value of a field on it and a write of fields.
// The project is read as the user's, and as the organization's when GitHub refuses that with a client error that is not a limit.

import { config } from '../config/active.mjs';
import { isBurstRefusal } from '../gh-burst/refusal.mjs';
import { PER_PAGE, restRead, restWrite } from './rest.mjs';

const OWNERS = ['users', 'orgs'];

export const projectPath = (kind) => `${kind}/${config().project.owner}/projectsV2/${config().project.number}`;

/** The text of a name GitHub gives as a string or as `{raw, html}`. */
export const textOf = (name) => (name !== null && typeof name === 'object' ? String(name.raw ?? '') : String(name ?? ''));

/** True when the error is a client error of GitHub that is not a limit: the project or the card is not there for REST. */
export function isClientRefusal(error) {
  const text = String(error.message);
  return /\(HTTP 4\d\d\)/.test(text) && !isBurstRefusal({ ok: false, timedOut: false, stdout: '', stderr: text });
}

/** `{path, fields}` of the project through REST, or null when neither the user's nor the organization's answers; throws on a limit, a server error or a time-out. */
export function readProject(root) {
  for (const kind of OWNERS) {
    const path = projectPath(kind);
    try {
      return { path, fields: restRead(root, `${path}/fields`, { per_page: PER_PAGE }) };
    } catch (error) {
      if (!isClientRefusal(error)) throw error;
    }
  }
  return null;
}

/** The field of the project called `name`, or undefined. */
export const fieldNamed = (project, name) => project.fields.find((field) => textOf(field.name) === name);

/** The option of the field called `name`, or undefined. */
export const optionNamed = (field, name) => (field.options ?? []).find((option) => textOf(option.name) === name);

/** The card of the issue in the repository of the configuration among the first page of the search, or null; the card itself says when it is archived. */
export function findCard(root, project, issue) {
  const items = restRead(root, `${project.path}/items`, { q: issue, per_page: PER_PAGE });
  if (!Array.isArray(items)) throw new Error(`GitHub did not answer the card of issue ${issue}`);
  const wanted = `/${config().repository}/issues/${Number(issue)}`.toLowerCase();
  const card = items.find((item) => item.content_type === 'Issue' && Number(item.content?.number) === Number(issue) && String(item.content?.html_url ?? '').toLowerCase().endsWith(wanted));
  return card ?? null;
}

/** The names of the options the card holds in the fields, a Map by field id with null for an empty one, from one read of the item. */
export function readValues(root, project, itemId, fields) {
  const item = restRead(root, `${project.path}/items/${itemId}`, { fields: fields.map((field) => field.id).join(',') });
  const held = item.fields ?? [];
  return new Map(fields.map((field) => {
    const entry = held.find((candidate) => String(candidate.id) === String(field.id));
    return [field.id, entry?.value ? textOf(entry.value.name) : null];
  }));
}

/** The name of the option the card holds in the field, or null when it is empty. */
export const readValue = (root, project, itemId, field) => readValues(root, project, itemId, [field]).get(field.id);

/** Writes the fields of the card, `[{id, value}]` with an option id or null to clear; throws with gh's error. */
export function writeFields(root, project, itemId, fields) {
  restWrite(root, 'PATCH', `${project.path}/items/${itemId}`, { fields });
}
