// The tree of a worktree as it stands, uncommitted and new files included, made in a copy of its index: no commit, no ref, and the real index, branch and files left as they are.

import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../../shell.mjs';

const lastLine = (result) => (result.stderr || result.stdout).trim().split('\n').at(-1);

function git(root, args, env) {
  const result = run('git', args, { cwd: root, env });
  if (!result.ok) throw new Error(`git ${args[0]} failed: ${lastLine(result) || `exit ${result.status}`}`);
  return result.stdout.trim();
}

/** An entry of `secretFiles` read without its "." and empty segments, "." when nothing is left. */
const plainEntry = (entry) => entry.split('/').filter((segment) => segment !== '' && segment !== '.').join('/') || '.';

/** The pathspecs of `secretFiles` with `magic` from the root of the worktree in any letter case: each entry as a path and as a pattern whose "*" crosses "/". */
const secretSpecs = (secretFiles, magic) => secretFiles.map(plainEntry).flatMap((entry) => [`:(top,literal,icase${magic})${entry}`, `:(top,icase${magic})${entry}`]);

const PATHSPEC_READINGS = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'];

/** The environment of git on the copy of the index at `index`: no optional lock and git's own reading of a pathspec. */
const snapshotEnv = (index) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !PATHSPEC_READINGS.includes(name.toUpperCase()))),
  GIT_INDEX_FILE: index,
  GIT_OPTIONAL_LOCKS: '0',
});

/** The hash of the tree of the worktree at `root` with every file git does not ignore and none of `secretFiles`, staged, committed or on disk; throws with git's line when it cannot be made. */
export function worktreeTree(root, secretFiles = []) {
  const real = git(root, ['rev-parse', '--path-format=absolute', '--git-path', 'index']);
  const temp = mkdtempSync(join(tmpdir(), 'autopilot-snapshot-'));
  try {
    const index = join(temp, 'index');
    if (existsSync(real)) copyFileSync(real, index);
    const env = snapshotEnv(index);
    git(root, ['add', '--all', '--', '.', ...secretSpecs(secretFiles, ',exclude')], env);
    if (secretFiles.length > 0) git(root, ['rm', '--cached', '--sparse', '-r', '-f', '-q', '--ignore-unmatch', '--', ...secretSpecs(secretFiles, '')], env);
    return git(root, ['write-tree'], env);
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
