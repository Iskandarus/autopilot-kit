// The lookup tables of the attribution: worktree name to issue and order of begin, branch to issue, pull request to issue.

import { branchWorktreeName, worktreeName } from '../read/sources.mjs';

function layer(entries) {
  const table = new Map();
  let order = 0;
  for (const { name, issue } of entries) {
    if (table.get(name)?.issue !== issue) table.set(name, { issue, order: order++ });
  }
  return table;
}

export function worktreeTable(events, sources) {
  const begun = events.filter((event) => event.event === 'begin' && event.worktree && event.issue !== undefined);
  const fromEvents = layer(begun.flatMap((event) => {
    const issue = Number(event.issue);
    return [{ name: worktreeName(String(event.worktree)), issue }, ...(event.branch ? [{ name: branchWorktreeName(String(event.branch)), issue }] : [])];
  }));
  const table = new Map(fromEvents);
  for (const [name, entry] of layer(sources.worktrees)) {
    if (!fromEvents.has(name)) table.set(name, { issue: entry.issue, order: entry.order + fromEvents.size });
  }
  return table;
}

export function branchTable(tasks, events, sources) {
  const entries = [
    ...tasks.filter((task) => task.branch !== '').map((task) => [task.branch, task.issue]),
    ...events.filter((event) => event.event === 'begin' && event.branch && event.issue !== undefined).map((event) => [String(event.branch), Number(event.issue)]),
    ...sources.branches.map(({ branch, issue }) => [branch, issue]),
  ];
  return new Map(entries);
}

export function pullTable(events) {
  return new Map(events.filter((event) => event.pr !== undefined && event.issue !== undefined).map((event) => [Number(event.pr), Number(event.issue)]));
}
