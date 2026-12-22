// The paths of the UI, by `ux.paths` of the configuration, among those a change touches.

import { config } from '../../../config/active.mjs';
import { matchesPattern } from '../../../config/patterns.mjs';
import { run } from '../../../shell.mjs';
import { changedPathsArgs, diffEnvironment, pathsOf } from '../../../task-diff/args.mjs';

/** The first of `paths` that is a path of the UI, or null when none is or the project has no section ux. */
export function uiPathOf(paths) {
  const patterns = config().ux?.paths ?? [];
  return paths.find((path) => patterns.some((pattern) => matchesPattern(pattern, path))) ?? null;
}

/** The first UI path the change at `head` touches as `{path}`, null when it touches none or the project has no section ux, or `{unread: true}` when `folder` cannot show that change. */
export function uiPathAt(folder, head) {
  if (!config().ux) return { path: null };
  const listed = head ? run('git', changedPathsArgs(`refs/remotes/origin/main...${head}`), { cwd: folder, env: diffEnvironment() }) : { ok: false };
  return listed.ok ? { path: uiPathOf(pathsOf(listed.stdout)) } : { unread: true };
}
