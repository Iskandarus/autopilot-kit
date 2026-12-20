// The testers' verdicts of a task as the run journals hold them. A verdict counts after the latest reopen, while the task's own diff (origin/main...head) keeps the patch id it had; with no worktree to compare, every verdict since the reopen counts, and when the worktree is there but its patch id cannot be read, none does.

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readEvents } from '../../analyze/read/journal.mjs';
import { begunTask } from '../../push/task.mjs';
import { runFolder } from '../../run/journal.mjs';
import { run } from '../../shell.mjs';
import { diffEnvironment, patchTextArgs } from '../../task-diff/args.mjs';
import { groupsOfTestOn, qaGroups, without } from './groups.mjs';

const EVENTS_FILE = /\.events\.jsonl$/;

/** Every event of every run journal, oldest first. */
export function allEvents(root) {
  const folder = runFolder(root);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => EVENTS_FILE.test(name)).sort().flatMap((name) => readEvents(join(folder, name)).events);
}

export const ofIssue = (events, issue) => events.filter((event) => Number(event.issue) === Number(issue));

const sinceReopen = (events) => events.slice(events.findLastIndex((event) => event.event === 'reopen') + 1);

const isVerdict = (event) => event.event === 'qa' && qaGroups().includes(event.group) && ['pass', 'fail'].includes(event.result);

export function patchIdOf(folder, head) {
  const diff = run('git', patchTextArgs(`refs/remotes/origin/main...${head}`), { cwd: folder, env: diffEnvironment() });
  if (!diff.ok || diff.stdout.trim() === '') return null;
  const id = run('git', ['patch-id', '--stable'], { cwd: folder, input: diff.stdout });
  return id.ok ? id.stdout.trim().split(/\s+/)[0] || null : null;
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
  const counts = (event) => current === ANY_PATCH || (current !== null && (event.patchId ?? patchIdOf(task.worktree, event.head)) === current);
  const holding = [...latest.values()].filter(counts);
  const groupsWith = (result) => qaGroups().filter((group) => holding.some((event) => event.group === group && event.result === result));
  return { passed: groupsWith('pass'), failed: groupsWith('fail') };
}

export function needsOf(events, issue) {
  const queued = ofIssue(events, issue).findLast((event) => event.event === 'test_queue' && Array.isArray(event.needs));
  return queued ? qaGroups().filter((group) => queued.needs.includes(group)) : null;
}

/** What the task needs, its verdicts that count and what is left to check; without a queue entry the needs are what Test on and the passes name. */
export function standingOf(root, issue, { testOn = null, events = allEvents(root) } = {}) {
  const task = taskOf(root, issue);
  const { passed, failed } = verdictsOf(root, issue, { events, task });
  const needs = needsOf(events, issue) ?? qaGroups().filter((group) => groupsOfTestOn(testOn).includes(group) || passed.includes(group));
  return { task, needs, passed, failed, left: without(needs, passed) };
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
