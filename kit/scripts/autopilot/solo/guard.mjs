// Who holds the main folder: while it is off main, a chat alone works there and no autopilot run uses it.

import { mainFolderTask } from '../service/state.mjs';
import { run } from '../shell.mjs';

export const MAIN = 'main';

export function currentBranch(root) {
  const found = run('git', ['branch', '--show-current'], { cwd: root });
  return found.ok ? found.stdout.trim() : '';
}

/** Names what the main folder is on when it is not on main, with the task a chat alone recorded for that branch; null on main. */
export function awayFromMain(root, stateDir) {
  const branch = currentBranch(root);
  if (branch === MAIN) return null;
  if (!branch) return 'a detached HEAD';
  const task = mainFolderTask(stateDir);
  return task?.branch === branch ? `${branch}, the branch of issue ${task.issue} that a chat works on alone` : branch;
}

export function mainFolderRefusal(root, stateDir) {
  const away = awayFromMain(root, stateDir);
  return away ? `The main folder is on ${away}, not main: no autopilot run uses it until it is back on main, with done-here after the merge.` : null;
}
