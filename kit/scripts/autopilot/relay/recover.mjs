// After a cut session: what each worktree in flight shows, and the prompt that gives each task to a fresh agent.

import { readFileSync } from 'node:fs';
import { currentJournal } from '../run/journal.mjs';
import { run } from '../shell.mjs';
import { tasksInFlight } from './journal.mjs';
import { batchWord } from '../run/launch.mjs';

function shown(result, empty) {
  if (!result.ok) return `not readable: ${(result.stderr || result.stdout).trim().split(/\r?\n/).at(-1) ?? ''}`.trim();
  return result.stdout.replace(/^(\s*\n)+/, '').trimEnd() || empty;
}

function block(label, value) {
  const [first, ...rest] = value.split(/\r?\n/);
  return [`  ${label}: ${first.trim()}`, ...rest.map((line) => `    ${line.trim()}`)];
}

export function recoverStep(context) {
  const journal = currentJournal(context.root);
  if (!journal) return { ok: false, reason: 'There is no open run journal: run start first.' };
  const tasks = tasksInFlight(readFileSync(journal, 'utf8')).map(({ issue, title, worktree }) => {
    if (!worktree) return { issue, title, worktree: null, status: 'no worktree in the journal', diff: '' };
    return {
      issue,
      title,
      worktree,
      status: shown(run('git', ['status', '--short', '--untracked-files=normal'], { cwd: worktree }), 'clean'),
      diff: shown(run('git', ['diff', '--stat', 'refs/remotes/origin/main...HEAD'], { cwd: worktree }), 'no diff'),
    };
  });
  return { ok: true, journal, tasks };
}

export function recoverPrompt({ batch, journal, why, tasks }) {
  const lines = [
    `/autopilot recover${batchWord(batch)} from the journal ${journal}`,
    `The last session was cut: ${why}.`,
    'Give each task in flight to a fresh agent with a recovery brief: why the last agent stopped and what its worktree shows. The agent reads the task notes of the worktree first. Do not resume the old agents.',
  ];
  if (tasks.length === 0) lines.push('No task is in flight in the journal.');
  for (const task of tasks) {
    lines.push(`- ${task.issue} ${task.title}, worktree ${task.worktree ?? 'none'}`);
    lines.push(...block('git status --short', task.status));
    if (task.worktree) lines.push(...block('git diff --stat origin/main...HEAD', task.diff));
  }
  return lines.join('\n');
}
