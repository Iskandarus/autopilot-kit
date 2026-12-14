// A write of one field of an opened card: a PATCH through REST for a card REST showed, else gh project by the issue's URL, as before.

import { fieldNamed, optionNamed, writeFields } from '../../gh-rest/cards.mjs';
import { forget } from '../fields/held-values.mjs';
import { issueView } from '../issues.mjs';
import { STATUS_FIELD, projectNumber, setSelectByUrl, setStatusByUrl } from './graphql.mjs';

/** The whole error on one line, at most 300 characters, for a reason. */
export const reasonOf = (error) => error.message.replace(/\s*\n\s*/g, ' ').trim().slice(0, 300);

const noOption = (fieldName, optionName) => new Error(fieldName === STATUS_FIELD ? `Project ${projectNumber()} has no status "${optionName}".` : `The ${fieldName} field has no option "${optionName}".`);

function patchOption(root, { rest, itemId }, fieldName, optionName) {
  const field = fieldNamed(rest.project, fieldName);
  if (!field) throw new Error(`Project ${projectNumber()} has no ${fieldName} field.`);
  const option = optionName === null ? null : optionNamed(field, optionName);
  if (optionName !== null && !option) throw noOption(fieldName, optionName);
  writeFields(root, rest.project, rest.id, [{ id: field.id, value: option ? option.id : null }]);
  if (!option) forget(root, fieldName, itemId);
}

/** Sets the option called `optionName` in the field of the opened card, or clears the field when it is null; throws when the write fails. */
export function writeOption(root, opened, fieldName, optionName) {
  if (opened.error) throw opened.error;
  if (opened.card?.rest) return patchOption(root, opened.card, fieldName, optionName);
  const url = opened.url ?? issueView(root, opened.number).url;
  return fieldName === STATUS_FIELD ? setStatusByUrl(root, url, optionName) : setSelectByUrl(root, url, fieldName, optionName);
}
