// What stands in the way of a roadmap row: the files it shares with the tasks in flight and the open issues that block it.

import { run } from '../../shell.mjs';
import { issueBody } from '../issues.mjs';
import { bodyFromRead } from './read.mjs';

const SECTION = /^##\s+Files \/ modules\s*$/im;
const NEXT_HEADING = /^##\s/m;
const CODE_SPAN = /`([^`\s]+)`/g;
const ROOT_FILE = /^[\w.-]*\.\w+$/;

const isInFolder = (token) => token.includes('/');

function namedIn(body) {
  const start = SECTION.exec(body ?? '');
  if (!start) return null;
  const rest = body.slice(start.index + start[0].length);
  const end = NEXT_HEADING.exec(rest);
  const section = end ? rest.slice(0, end.index) : rest;
  return [...section.matchAll(CODE_SPAN)].map((match) => match[1]);
}

export const filesOf = (body) => namedIn(body)?.filter(isInFolder) ?? null;

/** Every path of the Files / modules section once, a file at the root of the project too, or null without the section. */
export const allFilesOf = (body) => (namedIn(body) === null ? null : [...new Set(namedIn(body).filter((token) => isInFolder(token) || ROOT_FILE.test(token)))]);

function shared(first, second) {
  if (first === second) return first;
  if (first.endsWith('/') && second.startsWith(first)) return second;
  if (second.endsWith('/') && first.startsWith(second)) return first;
  return null;
}

/** The tasks of `flight`, each `{issue, files}`, that share a path with `files`, with the shared paths. */
export function overlapsOf(files, flight) {
  const result = [];
  for (const { issue, files: theirs } of flight) {
    const common = [...new Set(files.flatMap((mine) => theirs.map((other) => shared(mine, other)).filter(Boolean)))];
    if (common.length > 0) result.push({ issue, files: common });
  }
  return result;
}

/** Every recorded blocker of the issue as `{number, open}`, a closed one too, or null when they cannot be read. */
export function readBlockers(root, number) {
  const found = run('gh', ['api', `repos/{owner}/{repo}/issues/${number}/dependencies/blocked_by`], { cwd: root });
  if (!found.ok) return null;
  try {
    return JSON.parse(found.stdout).map((blocker) => ({ number: blocker.number, open: blocker.state === 'open' }));
  } catch {
    return null;
  }
}

export const openBlockers = (root, number) => readBlockers(root, number)?.filter(({ open }) => open).map((blocker) => blocker.number) ?? null;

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

const canStart = (row) => (row.blockedBy?.length ?? 0) === 0 && (row.overlaps?.length ?? 0) === 0;

function markRow(root, row, flight, warnings, read) {
  const files = filesOf(bodyOf(root, row.issue, read));
  if (files === null) warnings.push(`issue ${row.issue} has no Files / modules`);
  row.overlaps = files === null ? null : overlapsOf(files, flight);
  const blockers = openBlockers(root, row.issue);
  if (blockers === null) warnings.push(`dependencies of issue ${row.issue} not readable`);
  else row.blockedBy = blockers;
}

function markBacklogRow(root, row, flight, warnings, read) {
  const blockers = openBlockers(root, row.issue);
  if (blockers === null) {
    warnings.push(`dependencies of issue ${row.issue} not readable`);
    return false;
  }
  row.blockedBy = blockers;
  if (blockers.length > 0) return false;
  const files = filesOf(bodyOf(root, row.issue, read));
  if (files === null) warnings.push(`issue ${row.issue} has no Files / modules`);
  row.overlaps = files === null ? null : overlapsOf(files, flight);
  return canStart(row);
}

/** Marks the rows to take with `overlaps` and `blockedBy`, and keeps `backlog` only when no Todo row can start; returns the warnings for what could not be read; bodies come from `read` when it holds them. */
export function markRows(root, lists, read = null) {
  const { reopened, todo, backlog, inFlight } = lists;
  const warnings = [];
  const flight = flightOf(root, inFlight, warnings, read);
  for (const row of [...reopened, ...todo]) markRow(root, row, flight, warnings, read);
  const candidates = backlog.splice(0);
  if ([...reopened, ...todo].some(canStart)) return warnings;
  for (const row of candidates) {
    if (backlog.length >= BACKLOG_SHOWN) break;
    if (markBacklogRow(root, row, flight, warnings, read)) backlog.push(row);
  }
  return warnings;
}
