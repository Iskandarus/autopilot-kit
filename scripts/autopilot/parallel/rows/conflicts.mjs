// What stands in the way of a roadmap row: the files it shares with the tasks in flight and the open issues that block it.

import { blockersOf as recordedBlockers, issueBody } from '../issues.mjs';
import { isLeft, openNumbers, withRecorded } from '../waits/recorded.mjs';
import { cutTodo } from './queue.mjs';
import { bodyFromRead } from './read.mjs';

const SECTION = /^##\s+Files \/ modules\s*$/im;
const NEXT_HEADING = /^##\s/m;
const CODE_SPAN = /`([^`\s]+)`/g;

/** Every code span of the Files / modules section, or null without the section. */
export function spansOf(body) {
  const start = SECTION.exec(body ?? '');
  if (!start) return null;
  const rest = body.slice(start.index + start[0].length);
  const end = NEXT_HEADING.exec(rest);
  const section = end ? rest.slice(0, end.index) : rest;
  return [...section.matchAll(CODE_SPAN)].map((match) => match[1]);
}

export const filesOf = (body) => spansOf(body)?.filter((token) => token.includes('/')) ?? null;

function shared(first, second) {
  if (first === second) return first;
  if (first.endsWith('/') && second.startsWith(first)) return second;
  if (second.endsWith('/') && first.startsWith(second)) return first;
  return null;
}

function overlapsOf(files, flight) {
  const result = [];
  for (const { issue, files: theirs } of flight) {
    const common = [...new Set(files.flatMap((mine) => theirs.map((other) => shared(mine, other)).filter(Boolean)))];
    if (common.length > 0) result.push({ issue, files: common });
  }
  return result;
}

/** The recorded blockers of the issue as `{own, outside}`, or null when one of them cannot be read. */
export function readBlockers(root, number) {
  try {
    return recordedBlockers(root, number);
  } catch {
    return null;
  }
}

/** A reader of the blockers of an issue, as `readBlockers` answers them, that asks GitHub once for each; its `alreadyRead` answers only from what was asked before, undefined for the rest. */
export function blockersReader(root) {
  const known = new Map();
  const read = (number) => {
    if (!known.has(number)) known.set(number, readBlockers(root, number));
    return known.get(number);
  };
  return Object.assign(read, { alreadyRead: (number) => known.get(number) });
}

function bodyOf(root, number, read) {
  const known = bodyFromRead(read, number);
  if (known !== null) return known;
  try {
    return issueBody(root, number);
  } catch {
    return null;
  }
}

const BACKLOG_SHOWN = 5;

function flightOf(root, inFlight, warnings, read) {
  return inFlight.flatMap(({ issue }) => {
    const files = filesOf(bodyOf(root, issue, read));
    if (files === null) warnings.push(`issue ${issue} has no Files / modules`);
    return files === null ? [] : [{ issue, files }];
  });
}

const canStart = (row) => (row.blockedBy?.length ?? 0) === 0 && (row.overlaps?.length ?? 0) === 0 && !row.waitsFor && !row.unplanned;

/** Sets `waitsFor` on the row to its waits that are not done, when it has any, and answers whether it has. */
export function markWaits(row, waits) {
  const left = waits.filter(isLeft);
  if (left.length > 0) row.waitsFor = left;
  return left.length > 0;
}

function markRow(root, row, flight, warnings, { read, blockersOf, waitsOf }) {
  const files = filesOf(bodyOf(root, row.issue, read));
  if (files === null) warnings.push(`issue ${row.issue} has no Files / modules`);
  row.overlaps = files === null ? null : overlapsOf(files, flight);
  const blockers = blockersOf(row.issue);
  markWaits(row, withRecorded(waitsOf(row.issue), blockers));
  if (blockers === null) warnings.push(`dependencies of issue ${row.issue} not readable`);
  else row.blockedBy = openNumbers(blockers);
}

/** Marks a row that is shown only when it can start, and answers whether it can. */
function markStartingRow(root, row, flight, warnings, { read, blockersOf, waitsOf }) {
  if (row.unplanned) return false;
  const blockers = blockersOf(row.issue);
  if (blockers === null) {
    warnings.push(`dependencies of issue ${row.issue} not readable`);
    return false;
  }
  row.blockedBy = openNumbers(blockers);
  if (row.blockedBy.length > 0 || markWaits(row, blockers.outside) || markWaits(row, waitsOf(row.issue))) return false;
  const files = filesOf(bodyOf(root, row.issue, read));
  if (files === null) warnings.push(`issue ${row.issue} has no Files / modules`);
  row.overlaps = files === null ? null : overlapsOf(files, flight);
  return canStart(row);
}

const noneCanStart = ({ reopened, todo }) => ![...reopened, ...todo].some(canStart);

/** Marks the rows to take with `overlaps`, `blockedBy` and `waitsFor`, cuts `todo` to what next shows beside the rows just `freed`, and keeps `backlog` only when `opensBacklog` answers true for the marked lists, by default when no Todo row can start; returns the warnings for what could not be read; bodies come from `read` when it holds them. */
export function markRows(root, lists, { read = null, blockersOf = blockersReader(root), waitsOf = () => [], freed = [], opensBacklog = noneCanStart } = {}) {
  const { reopened, todo, backlog, inFlight } = lists;
  const warnings = [];
  const flight = flightOf(root, inFlight, warnings, read);
  const reads = { read, blockersOf, waitsOf };
  const mark = (row) => markRow(root, row, flight, warnings, reads);
  const markStarting = (row) => markStartingRow(root, row, flight, warnings, reads);
  reopened.forEach(mark);
  cutTodo(todo, { read, freed, mark, canStart, markStarting });
  const candidates = backlog.splice(0);
  if (!opensBacklog(lists)) return warnings;
  for (const row of candidates) {
    if (backlog.length >= BACKLOG_SHOWN) break;
    if (markStarting(row)) backlog.push(row);
  }
  return warnings;
}
