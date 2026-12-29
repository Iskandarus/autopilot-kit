// What stands in the way of a roadmap row: the files it shares with the tasks in flight and the open issues that block it.

import { run } from '../../shell.mjs';
import { issueBody } from '../issues.mjs';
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

/** The first page of the recorded blockers of the issue, each `{number, state, reason}` as GitHub gives it, a closed one too with why it was closed, or null when it cannot be read. */
function readBlockers(root, number) {
  const found = run('gh', ['api', `repos/{owner}/{repo}/issues/${number}/dependencies/blocked_by`], { cwd: root });
  if (!found.ok) return null;
  try {
    return JSON.parse(found.stdout).map((blocker) => ({ number: blocker.number, state: blocker.state, reason: blocker.state_reason ?? null }));
  } catch {
    return null;
  }
}

/** A reader of the blockers of an issue, as `readBlockers` answers them, that asks GitHub once for each. */
export function blockersReader(root) {
  const known = new Map();
  return (number) => {
    if (!known.has(number)) known.set(number, readBlockers(root, number));
    return known.get(number);
  };
}

const openOf = (blockers) => blockers?.filter(({ state }) => state === 'open').map(({ number }) => number) ?? null;

export const openBlockers = (root, number) => openOf(readBlockers(root, number));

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

const canStart = (row) => (row.blockedBy?.length ?? 0) === 0 && (row.overlaps?.length ?? 0) === 0 && !row.waitsFor;

/** Sets `waitsFor` on the row to its waits that are not done, when it has any, and answers whether it has. */
export function markWaits(row, waits) {
  const left = waits.filter(({ state }) => state !== 'done');
  if (left.length > 0) row.waitsFor = left;
  return left.length > 0;
}

function markRow(root, row, flight, warnings, { read, blockersOf, waitsOf }) {
  markWaits(row, waitsOf(row.issue));
  const files = filesOf(bodyOf(root, row.issue, read));
  if (files === null) warnings.push(`issue ${row.issue} has no Files / modules`);
  row.overlaps = files === null ? null : overlapsOf(files, flight);
  const blockers = openOf(blockersOf(row.issue));
  if (blockers === null) warnings.push(`dependencies of issue ${row.issue} not readable`);
  else row.blockedBy = blockers;
}

/** Marks a row that is shown only when it can start, and answers whether it can. */
function markStartingRow(root, row, flight, warnings, { read, blockersOf, waitsOf }) {
  const blockers = openOf(blockersOf(row.issue));
  if (blockers === null) {
    warnings.push(`dependencies of issue ${row.issue} not readable`);
    return false;
  }
  row.blockedBy = blockers;
  if (blockers.length > 0 || markWaits(row, waitsOf(row.issue))) return false;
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
