// Sorts the roadmap rows of the service by where their task is on the board: reopened, to do, blocked, being worked on, or waiting on the owner; a row to take whose issue an untrusted author opened is held until the owner releases it.

import { authorJudge, isReleased } from '../../issues/authors.mjs';
import { isHeld } from '../fields/held-values.mjs';
import { boardReadReason } from '../graphql-limit/reason.mjs';
import { HOLD_LABEL, REOPENED_LABEL } from '../issues.mjs';
import { STATUS, STATUS_FIELD } from '../project.mjs';
import { stepOf } from '../tasks.mjs';
import { readRows, rowIssue } from './read.mjs';

const TODO_SHOWN = 5;
export const WORKED_ON = [STATUS.progress, STATUS.review, STATUS.readytest, STATUS.test];
const NOT_TAKEN = [STATUS.done, STATUS.cancelled];
const TO_TAKE = ['reopened', 'todo', 'backlog'];

function boardWarning(root, read) {
  if (isHeld(root, STATUS_FIELD)) return "Some cards have lost their status until the restore puts it back, so the roadmap rows' copies of the statuses are used.";
  if (read.refusal) return boardReadReason(root, `The project board is not readable, so the roadmap rows' copies of the statuses are used: ${read.refusal.message.split('\n')[0]}`);
  return null;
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

/** Sorts the rows by the read of their issues, made here when none is given, with `authorWarning` when the signed-in account could not be read; throws when an issue is not readable. */
export function queue(root, rows, read = readRows(root, rows)) {
  const warning = boardWarning(root, read);
  const byBoard = warning === null;
  const judge = authorJudge(root);
  const result = { reopened: [], todo: [], backlog: [], held: [], blocked: [], noCard: [], inFlight: [], waiting: [], removed: [], warning };
  const changes = [];
  for (const row of rows) {
    const issue = rowIssue(root, read, row.issue);
    if (!issue.open) {
      result.removed.push({ issue: row.issue, title: row.title });
      continue;
    }
    const status = byBoard ? issue.card?.status ?? '' : STATUS[row.status] ?? '';
    const step = byBoard ? stepOf(status) : null;
    if (step && step !== row.status) changes.push({ issue: row.issue, status: step });
    const list = byBoard && !issue.card ? 'noCard' : listFor(status, issue.labels);
    if (TO_TAKE.includes(list) && !isReleased(issue.labels) && !judge.trusts(issue)) {
      result.held.push({ issue: row.issue, title: row.title, author: issue.author ?? null, association: issue.association ?? null });
      continue;
    }
    if (!list || (list === 'todo' && result.todo.length >= TODO_SHOWN)) continue;
    result[list].push({ issue: row.issue, title: row.title, status });
  }
  return { ...result, changes, authorWarning: judge.warning() };
}
