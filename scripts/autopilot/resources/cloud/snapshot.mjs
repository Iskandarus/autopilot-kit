// The tree of a worktree as it stands, uncommitted and new files included, made in a copy of its index: no commit, no ref, and the real index, branch and files left as they are.

import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../../shell.mjs';
import { secretFileMatcher } from '../secrets/files.mjs';

const lastLine = (result) => (result.stderr || result.stdout).trim().split('\n').at(-1);

function gitOutput(root, args, env, options = {}) {
  const result = run('git', args, { cwd: root, env, ...options });
  if (!result.ok) throw new Error(`git ${args[0]} failed: ${lastLine(result) || `exit ${result.status}`}`);
  return result.stdout;
}

const git = (root, args, env) => gitOutput(root, args, env).trim();

const secretPaths = (root, isSecret, env) => gitOutput(root, ['ls-files', '--cached', '--full-name', '-z'], env, { encoding: 'latin1' })
  .split('\0').filter((path) => path !== '' && isSecret(path));

/** Takes every file of `secretFiles` out of the index of `env`; throws when one is still in it. */
function takeOutSecrets(root, secretFiles, env) {
  const isSecret = secretFileMatcher(secretFiles);
  const paths = secretPaths(root, isSecret, env);
  if (paths.length === 0) return;
  gitOutput(root, ['update-index', '--force-remove', '-z', '--stdin'], env, { input: Buffer.from(`${paths.join('\0')}\0`, 'latin1') });
  const left = secretPaths(root, isSecret, env).length;
  if (left > 0) throw new Error(`git update-index left files of secretFiles in the copy of the index: ${left}`);
}

const PATHSPEC_READINGS = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'];

/** The environment of this process with git's own reading of a pathspec. */
export const ownPathspecs = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !PATHSPEC_READINGS.includes(name.toUpperCase())));

/** The environment of git on the copy of the index at `index`: no optional lock and git's own reading of a pathspec. */
const snapshotEnv = (index) => ({
  ...ownPathspecs(),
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
    git(root, ['add', '--all', '--', '.'], env);
    if (secretFiles.length > 0) takeOutSecrets(root, secretFiles, env);
    return git(root, ['write-tree'], env);
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
