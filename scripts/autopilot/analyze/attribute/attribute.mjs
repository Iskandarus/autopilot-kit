// Attributes each subagent to a task: by the folders its transcript records, else by the journal's agent lines, else by what its first prompt names.

import { branchTable, pullTable, worktreeTable } from './tables.mjs';
import { promptIssue } from './prompt.mjs';

export const UNASSIGNED = 'unassigned';
export const METHODS = ['worktree', 'journal', 'prompt'];
const DESCRIPTION_LIMIT = 100;

function byFolders(agent, worktrees) {
  const lines = new Map();
  for (const [folder, count] of Object.entries(agent.folders ?? {})) {
    const segments = new Set(folder.split('/'));
    for (const name of worktrees.keys()) if (segments.has(name)) lines.set(name, (lines.get(name) ?? 0) + count);
  }
  const ranked = [...lines].sort(([nameA, a], [nameB, b]) => b - a || worktrees.get(nameA).order - worktrees.get(nameB).order);
  return ranked.length > 0 ? worktrees.get(ranked[0][0]).issue : undefined;
}

export function attribute(agents, { tasks, events, sources }) {
  const worktrees = worktreeTable(events, sources);
  const branches = branchTable(tasks, events, sources);
  const pulls = pullTable(events);
  const known = new Set([...tasks.map((task) => task.issue), ...events.filter((event) => event.issue !== undefined).map((event) => Number(event.issue)), ...[...worktrees.values()].map((entry) => entry.issue)]);
  const listed = new Map(sources.agents);
  for (const task of tasks) for (const id of task.agents) listed.set(id, task.issue);

  const judge = (agent) => {
    const prompt = agent.firstPrompt ?? '';
    const attempts = [
      ['worktree', () => byFolders(agent, worktrees)],
      ['journal', () => listed.get(agent.id)],
      ['prompt', () => promptIssue(prompt, { worktrees, branches, pulls, known })],
    ];
    for (const [method, find] of attempts) {
      const issue = find();
      if (issue !== undefined) return { task: String(issue), method };
    }
    return { task: UNASSIGNED, method: UNASSIGNED };
  };
  return agents.map((agent) => ({ ...agent, ...judge(agent) }));
}

const firstLine = (agent) => (agent.firstPrompt ?? '').split('\n').map((text) => text.trim()).find((text) => text !== '') ?? '';

export function describe(agent) {
  return { id: agent.id, role: agent.role, description: firstLine(agent).slice(0, DESCRIPTION_LIMIT) };
}

export const summary = (agent) => (agent.description || firstLine(agent)).slice(0, DESCRIPTION_LIMIT);
