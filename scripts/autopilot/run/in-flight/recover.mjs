// After a cut session: what each worktree in flight shows.

import { readFileSync } from 'node:fs';
import { currentJournal } from '../journal.mjs';
import { run } from '../../shell.mjs';
import { tasksInFlight } from './tasks.mjs';

function shown(result, empty) {
  if (!result.ok) return `not readable: ${(result.stderr || result.stdout).trim().split(/\r?\n/).at(-1) ?? ''}`.trim();
  return result.stdout.replace(/^(\s*\n)+/, '').trimEnd() || empty;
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
