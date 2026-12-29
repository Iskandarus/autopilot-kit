// Sorts the roadmap rows of the service by where their task is on the board: reopened, to do, blocked, being worked on, or waiting on the owner; a row to take whose issue an untrusted author opened is held until the owner releases it and again once an editor not trusted changes its body after that.

import { config } from '../../config/active.mjs';
import { authorJudge } from '../../issues/authors.mjs';
import { holdOf } from '../../issues/release.mjs';
import { isHeld } from '../fields/held-values.mjs';
import { boardReadReason } from '../graphql-limit/reason.mjs';
import { HOLD_LABEL, REOPENED_LABEL } from '../issues.mjs';
import { STATUS, STATUS_FIELD } from '../project.mjs';
import { stepOf } from '../tasks.mjs';
import { readIssue, readRows, rowIssue } from './read.mjs';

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

const isOnHold = (read, { issue }) => readIssue(read, issue)?.labels.includes(HOLD_LABEL) ?? false;

/** Cuts `todo` to what next shows, marked by `mark`: its first five rows, those just `freed` beside them, and while fewer than five of all these pass `canStart` the rows beyond that `markStarting` marks and answers true for; with `flow.next` on a row with the label `on-hold` is not one of the five. */
export function cutTodo(todo, { read, freed, mark, canStart, markStarting }) {
  const takesPlace = (row) => !(config().flow.next && isOnHold(read, row));
  const justFreed = new Set(freed.map(({ issue }) => issue));
  const shown = new Set();
  let places = 0;
  for (const row of todo) {
    const beside = justFreed.has(row.issue);
    if (!beside && places >= TODO_SHOWN) continue;
    if (!beside && takesPlace(row)) places += 1;
    shown.add(row);
  }
  shown.forEach(mark);
  let starting = [...shown].filter((row) => takesPlace(row) && canStart(row)).length;
  for (const row of todo) {
    if (starting >= TODO_SHOWN) break;
    if (shown.has(row) || isOnHold(read, row) || !markStarting(row)) continue;
    shown.add(row);
    starting += 1;
  }
  todo.splice(0, todo.length, ...todo.filter((row) => shown.has(row)));
}

/** Sorts the rows by the read of their issues, made here when none is given, with every Todo row in `todo`, and with `authorWarning` when the signed-in account, or the last edit or release time of a released issue, could not be read; throws when an issue is not readable. */
export function queue(root, rows, read = readRows(root, rows)) {
  const warning = boardWarning(root, read);
  const byBoard = warning === null;
  const judge = authorJudge(root);
  const result = { reopened: [], todo: [], backlog: [], held: [], blocked: [], noCard: [], inFlight: [], waiting: [], removed: [], warning };
  const changes = [];
  const releaseWarnings = [];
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
    const hold = TO_TAKE.includes(list) ? holdOf(root, judge, row.issue, issue, issue.edit) : { held: false };
    if (hold.warning) releaseWarnings.push(hold.warning);
    if (hold.held) {
      result.held.push({ issue: row.issue, title: row.title, author: issue.author ?? null, association: issue.association ?? null });
      continue;
    }
    if (!list) continue;
    result[list].push({ issue: row.issue, title: row.title, status });
  }
  const authorWarning = [judge.warning(), ...releaseWarnings].filter(Boolean).join(' ') || null;
  return { ...result, changes, authorWarning };
}
