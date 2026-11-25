// A single select field of the board, found by name at run time, set on a card, cleared and read.

import { gh } from '../../shell.mjs';
import { projectNumber, where } from '../project.mjs';
import { graphql } from './graphql.mjs';
import { forget } from './held-values.mjs';

export function findField(root, name) {
  const fields = JSON.parse(gh(['project', 'field-list', ...where()], root)).fields;
  return fields.find((field) => field.name === name) ?? null;
}

function itemOf(root, issueUrl) {
  return JSON.parse(gh(['project', 'item-add', ...where(), '--url', issueUrl], root)).id;
}

/** Sets the option called `optionName` on the card, or clears the field when it is null. */
export function setSelect(root, issueUrl, fieldName, optionName) {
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

export function trySetSelect(root, issueUrl, fieldName, optionName, shownName) {
  try {
    setSelect(root, issueUrl, fieldName, optionName);
    return { ok: true };
  } catch (error) {
    const reason = error.message.split('\n')[0];
    console.warn(`Project ${fieldName} "${shownName}" not set: ${reason}`);
    return { ok: false, reason };
  }
}

/** The name of the option the board item holds in the field, or null when it is empty. */
export function readItemSelect(root, itemId, fieldName) {
  const query = `query($id:ID!){node(id:$id){... on ProjectV2Item{value:fieldValueByName(name:${JSON.stringify(fieldName)}){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}`;
  return graphql(root, query, { id: itemId }).data.node.value?.name ?? null;
}

export function readSelect(root, issueUrl, fieldName) {
  return readItemSelect(root, itemOf(root, issueUrl), fieldName);
}
