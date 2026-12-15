// The task's card on the GitHub Project: its Status follows the lifecycle of the task.

import { gh } from '../shell.mjs';
import { addOptions } from './fields/options.mjs';
import { STATUS_FIELD, forgetStatusMeta, projectNumber, statusMeta, where } from './card/graphql.mjs';
import { openCard } from './card/open.mjs';
import { reasonOf, writeOption } from './card/write.mjs';

export { STATUS_FIELD, projectNumber, where };
export { readCard, readCardOrThrow } from './card/open.mjs';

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

const ITEM_LIMIT = '2000';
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

export function ensureStatuses(root) {
  forgetStatusMeta();
  const { fieldId, options } = statusMeta(root);
  const result = addOptions(root, { id: fieldId, name: STATUS_FIELD, options }, Object.values(STATUS));
  forgetStatusMeta();
  return result;
}

/** Sets the Status of the opened card to `name`; throws when the write fails. */
export const setStatus = (root, opened, name) => writeOption(root, opened, STATUS_FIELD, name);

/** Opens the issue's card when `opened` is not given; answers whether the Status was set, and warns with the reason when not. */
export function trySetStatus(root, number, name, opened = openCard(root, number)) {
  try {
    setStatus(root, opened, name);
    return true;
  } catch (error) {
    console.warn(`Project status "${name}" not set: ${reasonOf(error)}`);
    return false;
  }
}
