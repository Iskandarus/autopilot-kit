// The rows of `next` that wait for a plan: each marked `unplanned` when `begin` would refuse it for its plan, and `toPlan`, the tasks to put into the next one.

import { once } from '../../../gh-rest/once.mjs';
import { holdOf } from '../../../issues/release.mjs';
import { HOLD_LABEL } from '../../../parallel/issues.mjs';
import { isOwnRepository } from '../../../parallel/links/children.mjs';
import { branchOf, onlySubissues } from '../../../parallel/rows/action/body.mjs';
import { readIssue } from '../../../parallel/rows/read.mjs';
import { mergedAutoMerge } from '../../merge/setting.mjs';
import { agreedIn, standingOf, taskAsRead } from '../refined/standing.mjs';
import { planOf } from '../sections.mjs';
import { cardsKept } from './proposals.mjs';
import { sharedReads } from './reads.mjs';
import { refusedByPlan } from './refusal.mjs';

const OPEN = 'open';
const UNREAD = 'unread';
const TO_PLAN_SHOWN = 20;

const lastLine = (error) => error.message.trim().split('\n').at(-1).slice(0, 300);

/** Whether the Plan of `parent` and task `number` read as its card showed them. */
function readsAsShown({ plan, tasks }, parent, number, { bodyOf }) {
  if (!agreedIn({ tasks }, number) || planOf(parent, bodyOf(parent)).hash !== plan) return false;
  return standingOf({ tasks, refinements: [] }, taskAsRead(number, bodyOf(number))).reason === undefined;
}

/** The number of the parent in this repository, or null. */
function ownParent({ parentOf }, number) {
  const parent = parentOf(number);
  return parent && isOwnRepository(parent.repository) ? parent.number : null;
}

/** `{state}` of a task outside every agreed plan, with the `plan` whose card waits or was declined. */
function stateOf(number, { reads, cards }) {
  const parent = ownParent(reads, number);
  const kept = parent === null ? null : cards()(parent);
  return kept && readsAsShown(kept.card, parent, number, reads) ? { state: kept.state, plan: parent } : { state: OPEN };
}

/** The mark of a row, null for one `begin` takes, or `{code: 'unread'}` with why the plan could not be read given to `onUnread`. */
function markOf(root, number, { labels, body }, shared, onUnread) {
  try {
    const refused = refusedByPlan(root, number, { branch: branchOf(body ?? ''), labels }, shared);
    return refused && { ...refused, ...stateOf(number, shared) };
  } catch (error) {
    onUnread(number, lastLine(error));
    return { code: UNREAD };
  }
}

function unreadWarnings(unread) {
  const byReason = Map.groupBy(unread, ({ why }) => why);
  return [...byReason].map(([why, rows]) => `whether ${rows.map(({ number }) => number).join(', ')} ${rows.length === 1 ? 'is' : 'are'} in a plan the owner agreed could not be read: ${why}`);
}

function toPlanOf(rows, issueOf, { reads }) {
  const isListed = (row) => row.unplanned?.state === OPEN && !issueOf(row).labels.includes(HOLD_LABEL) && !onlySubissues(issueOf(row).body);
  const listed = rows.filter(isListed).map(({ issue, unplanned: { code } }) => {
    const parent = ownParent(reads, issue);
    return { issue, code, ...(parent === null ? {} : { parent }) };
  });
  const left = listed.length - TO_PLAN_SHOWN;
  return listed.length === 0 ? {} : { toPlan: listed.slice(0, TO_PLAN_SHOWN), ...(left > 0 ? { toPlanLeft: left } : {}) };
}

/** A judge of the rows of `blocked`, which the sorting does not judge by their author: whether `begin` refuses one for its author, before it looks at its plan; the warnings of what it could not read go to `warnings`. */
function heldAmong(root, blocked, judge, warnings) {
  return (row, issue) => {
    if (!blocked.includes(row)) return false;
    const { held, warning } = holdOf(root, judge, row.issue, issue, issue.edit);
    if (warning) warnings.push(warning);
    return held;
  };
}

/** With merges by the session on, sets `unplanned: {code, state, plan, version}` on each row of `todo`, `backlog` and `blocked` that `begin` would refuse for its plan; answers `listed`, the `toPlan` and `toPlanLeft` of the answer in the order of the roadmap `rows`, and the `warnings` for what could not be read. */
export function markUnplanned(context, { todo, backlog, blocked }, { rows, read, judge }) {
  const { root } = context;
  if (!mergedAutoMerge(root).enabled) return { listed: {}, warnings: [] };
  const positions = new Map(rows.map(({ issue }, at) => [issue, at]));
  const inOrder = [...todo, ...backlog, ...blocked].sort((first, second) => positions.get(first.issue) - positions.get(second.issue));
  const issueOf = (row) => readIssue(read, row.issue);
  const shared = { ...sharedReads(root, read), cards: once(() => cardsKept(context)) };
  const unread = [];
  const warnings = [];
  const isHeld = heldAmong(root, blocked, judge, warnings);
  for (const row of inOrder) {
    const issue = issueOf(row);
    if (isHeld(row, issue)) continue;
    const mark = markOf(root, Number(row.issue), issue, shared, (number, why) => unread.push({ number, why }));
    if (mark) row.unplanned = mark;
  }
  return { listed: toPlanOf(inOrder, issueOf, shared), warnings: [...warnings, ...unreadWarnings(unread)] };
}
