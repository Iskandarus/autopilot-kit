// Whether every task a session took is merged, cancelled or blocked only by tasks outside the session, or by what a line of its body names.

import { blockersOf, issueRead } from '../parallel/issues.mjs';
import { STATUS, statusByIssue } from '../parallel/project.mjs';
import { countOf } from '../parallel/waits/recorded.mjs';
import { waitsIn } from '../parallel/waits/state.mjs';

const OPEN_REASON = {
  [STATUS.backlog]: 'backlog',
  [STATUS.todo]: 'todo',
  [STATUS.progress]: 'in_progress',
  [STATUS.review]: 'in_review',
  [STATUS.readytest]: 'ready_for_test',
  [STATUS.test]: 'in_test',
  [STATUS.owner]: 'waiting_owner',
};
const SETTLED = [STATUS.done, STATUS.cancelled];

export function parseShift(args) {
  const text = args.find((arg) => arg.startsWith('shift='))?.slice('shift='.length);
  if (text === undefined) throw new Error('Name the shift: settled shift=<n,n,...>.');
  const issues = text.split(',').filter((part) => part !== '');
  if (!issues.every((part) => /^[1-9]\d*$/.test(part))) throw new Error('shift takes issue numbers separated by commas.');
  return issues.map(Number);
}

function reasonOpen(root, issue, status, shift) {
  if (status === STATUS.blocked) {
    const blockers = blockersOf(root, issue);
    if (countOf(blockers) === 0) return waitsIn(root, issue, issueRead(root, issue)).length > 0 ? null : 'blocked_without_blocker';
    return blockers.own.some(({ number }) => shift.includes(number)) ? 'blocked_by_shift' : null;
  }
  if (SETTLED.includes(status)) return null;
  return OPEN_REASON[status] ?? 'no_status';
}

export function settledStep({ root }, args) {
  let shift;
  try {
    shift = parseShift(args);
  } catch (error) {
    return { ok: false, reason: error.message };
  }
  const board = statusByIssue(root);
  const open = [];
  for (const issue of shift) {
    const status = board.get(issue)?.status ?? '';
    const reason = reasonOpen(root, issue, status, shift);
    if (reason) open.push({ issue, status, reason });
  }
  return { ok: true, settled: open.length === 0, open };
}
