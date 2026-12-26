// The testers' verdicts of a task as the run journals hold them. A verdict counts after the latest reopen, for the head it names or while the task's own diff (origin/main...head) keeps the patch id it had; with no worktree to compare, every verdict since the reopen counts, and when the worktree is there but its patch id cannot be read, none does. In a project with the section ux a pass of a UI change covers its group only with that group's UX report of the change.

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readEvents } from '../../analyze/read/journal.mjs';
import { begunTask } from '../../push/task.mjs';
import { runFolder } from '../../run/journal.mjs';
import { run } from '../../shell.mjs';
import { diffEnvironment, patchTextArgs } from '../../task-diff/args.mjs';
import { patchHash } from '../../task-diff/patch-hash.mjs';
import { groupsOfTestOn, qaGroups, without } from './groups.mjs';
import { uiPathAt } from './ux/paths.mjs';
import { readReports } from './ux/record.mjs';

const EVENTS_FILE = /\.events\.jsonl$/;

/** The event log of every run journal, oldest first, each `{name, events, skippedLines}`. */
export function eventLogs(root) {
  const folder = runFolder(root);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => EVENTS_FILE.test(name)).sort().map((name) => ({ name, ...readEvents(join(folder, name)) }));
}

/** Every event of every run journal, oldest first. */
export const allEvents = (root) => eventLogs(root).flatMap(({ events }) => events);

export const ofIssue = (events, issue) => events.filter((event) => Number(event.issue) === Number(issue));

const sinceReopen = (events) => events.slice(events.findLastIndex((event) => event.event === 'reopen') + 1);

const isVerdict = (event) => event.event === 'qa' && qaGroups().includes(event.group) && ['pass', 'fail'].includes(event.result);

/** The id of the change at `head`, taken from every byte of it; null when it cannot be read or is empty. */
export function patchIdOf(folder, head) {
  const diff = run('git', patchTextArgs(`refs/remotes/origin/main...${head}`), { cwd: folder, env: diffEnvironment(), encoding: 'latin1' });
  return diff.ok ? patchHash(diff.stdout) : null;
}

/** The task's branch, worktree and the head its worktree holds, or null when the journals name no worktree that is there. */
export function taskOf(root, issue) {
  const task = begunTask(root, Number(issue));
  if (!task || !existsSync(task.worktree)) return null;
  const head = run('git', ['rev-parse', 'HEAD'], { cwd: task.worktree });
  return head.ok ? { ...task, head: head.stdout.trim() } : null;
}

const ANY_PATCH = Symbol('any patch');

function worktreeThere(root, issue) {
  const task = begunTask(root, Number(issue));
  return Boolean(task && existsSync(task.worktree));
}

/** The patch id a verdict must carry to count: any with no worktree to compare, none (null) when the worktree's own cannot be read. */
function currentPatchOf(root, issue, task) {
  if (task) return patchIdOf(task.worktree, task.head);
  return worktreeThere(root, issue) ? null : ANY_PATCH;
}

/** The groups whose latest verdict still counts, as `{passed, failed}`. */
export function verdictsOf(root, issue, { events = allEvents(root), task = taskOf(root, issue) } = {}) {
  const current = currentPatchOf(root, issue, task);
  const latest = new Map();
  for (const event of sinceReopen(ofIssue(events, issue)).filter(isVerdict)) latest.set(event.group, event);
  const counts = (event) => current === ANY_PATCH || (current !== null && (event.head === task.head || (event.patchId ?? patchIdOf(task.worktree, event.head)) === current));
  const holding = [...latest.values()].filter(counts);
  const groupsWith = (result) => qaGroups().filter((group) => holding.some((event) => event.group === group && event.result === result));
  return { passed: groupsWith('pass'), failed: groupsWith('fail') };
}

export function needsOf(events, issue) {
  const queued = ofIssue(events, issue).findLast((event) => event.event === 'test_queue' && Array.isArray(event.needs));
  return queued ? qaGroups().filter((group) => queued.needs.includes(group)) : null;
}

/** The groups of `passed` whose pass covers their need for the change at `head`: all of them, but for a change of the UI only those with a UX report of it. */
function covering(root, passed, head) {
  if (passed.length === 0 || !uiPathAt(root, head).path) return passed;
  const patchId = patchIdOf(root, head);
  const reports = patchId ? readReports(root, patchId) : {};
  return passed.filter((group) => group in reports);
}

/** What the task needs, its fails that count, the passes that cover a need and what is left to check; without a queue entry the needs are what Test on and the passes name. */
export function standingOf(root, issue, { testOn = null, events = allEvents(root) } = {}) {
  const task = taskOf(root, issue);
  const { passed, failed } = verdictsOf(root, issue, { events, task });
  const needs = needsOf(events, issue) ?? qaGroups().filter((group) => groupsOfTestOn(testOn).includes(group) || passed.includes(group));
  const covered = covering(root, passed, task?.head ?? latestTake(events, issue)?.head);
  return { task, needs, passed: covered, failed, left: without(needs, covered) };
}

export const arrivalOf = (events, issue) => ofIssue(events, issue).findLast((event) => event.event === 'test_queue')?.ts ?? null;

export const latestTake = (events, issue, group) => ofIssue(events, issue).findLast((event) => event.event === 'test_take' && (!group || event.group === group)) ?? null;

/** Whether a group has passed the task since its latest reopen, whatever the head. */
export const halfChecked = (events, issue) => sinceReopen(ofIssue(events, issue)).some((event) => isVerdict(event) && event.result === 'pass');

export const failedSinceReopen = (events, issue) => sinceReopen(ofIssue(events, issue)).some((event) => isVerdict(event) && event.result === 'fail');

export function sessionStartOf(events) {
  const starts = events.filter((event) => event.event === 'session_start' && event.ts).map((event) => event.ts).sort();
  return starts.at(-1) ?? null;
}
