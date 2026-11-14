// Sorts the roadmap rows of the service by where their task is on the board: reopened, to do, blocked, being worked on, or waiting on the owner.

import { isHeld } from '../fields/held-values.mjs';
import { boardReadReason } from '../graphql-limit/reason.mjs';
import { HOLD_LABEL, REOPENED_LABEL, issueState } from '../issues.mjs';
import { STATUS, STATUS_FIELD, statusByIssue } from '../project.mjs';
import { stepOf } from '../tasks.mjs';

const TODO_SHOWN = 5;
const WORKED_ON = [STATUS.progress, STATUS.review, STATUS.readytest, STATUS.test];
const NOT_TAKEN = [STATUS.done, STATUS.cancelled];

function projectStatuses(root) {
  if (isHeld(root, STATUS_FIELD)) return { statuses: null, warning: "Some cards have lost their status until the restore puts it back, so the roadmap rows' copies of the statuses are used." };
  try {
    return { statuses: statusByIssue(root), warning: null };
  } catch (error) {
    return { statuses: null, warning: boardReadReason(root, `The project board is not readable, so the roadmap rows' copies of the statuses are used: ${error.message.split('\n')[0]}`) };
  }
}

function listFor(status, labels) {
  if (status === STATUS.backlog) return labels.includes(HOLD_LABEL) ? null : 'backlog';
  if (status === STATUS.owner) return 'waiting';
  if (WORKED_ON.includes(status)) return 'inFlight';
  if (status === STATUS.blocked) return 'blocked';
  if (NOT_TAKEN.includes(status)) return null;
  if (labels.includes(REOPENED_LABEL)) return 'reopened';
  return 'todo';
}

export function queue(root, rows) {
  const { statuses, warning } = projectStatuses(root);
  const result = { reopened: [], todo: [], backlog: [], blocked: [], noCard: [], inFlight: [], waiting: [], removed: [], warning };
  const changes = [];
  for (const row of rows) {
    const state = issueState(root, row.issue);
    if (!state.open) {
      result.removed.push({ issue: row.issue, title: row.title });
      continue;
    }
    const status = statuses ? statuses.get(row.issue)?.status ?? '' : STATUS[row.status] ?? '';
    const step = statuses ? stepOf(status) : null;
    if (step && step !== row.status) changes.push({ issue: row.issue, status: step });
    const list = statuses && !statuses.has(row.issue) ? 'noCard' : listFor(status, state.labels);
    if (!list || (list === 'todo' && result.todo.length >= TODO_SHOWN)) continue;
    result[list].push({ issue: row.issue, title: row.title, status });
  }
  return { ...result, changes };
}
