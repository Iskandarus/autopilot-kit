// The tree of a worktree as it stands, uncommitted and new files included, made in a copy of its index: no commit, no ref, and the real index, branch and files left as they are.

import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../../shell.mjs';

const lastLine = (result) => (result.stderr || result.stdout).trim().split('\n').at(-1);

function gitOutput(root, args, env, options = {}) {
  const result = run('git', args, { cwd: root, env, ...options });
  if (!result.ok) throw new Error(`git ${args[0]} failed: ${lastLine(result) || `exit ${result.status}`}`);
  return result.stdout;
}

const git = (root, args, env) => gitOutput(root, args, env).trim();

/** An entry of `secretFiles` read without its "." and empty segments. */
const plainEntry = (entry) => entry.split('/').filter((segment) => segment !== '' && segment !== '.').join('/');

/** The UTF-8 bytes of `text`, one character each, as the paths of git are read here. */
const byteText = (text) => Buffer.from(text, 'utf8').toString('latin1');

const LETTER_OUTSIDE_ASCII = '[\\xc0-\\xff][\\x80-\\xbf]+';
const ANY_ONE = `(?:${LETTER_OUTSIDE_ASCII}|.)`;
const ANY_FOLDERS = '(?:.*/)?';

const TOKENS = /(?:\*{2,}\/)+|\*+|\?|\[[!^]?\]?(?:\[:[^\]]*:\]|[^\]])*\]|\[|[^*?[]+/g;

const literally = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** A bracket of a pattern as a regular expression: the name written so, or one character it lists; any one character when it is negated or holds a class or a range that runs backwards. */
function bracketSource(token) {
  const listed = token.slice(1, -1);
  const backwards = [...listed.matchAll(/(.)-(.)/gs)].some(([, from, to]) => from > to);
  if (backwards || /^[!^]|\[:/.test(listed)) return `(?:${literally(token)}|${ANY_ONE})`;
  const letters = /[\x80-\xff]/.test(listed) ? `|${LETTER_OUTSIDE_ASCII}` : '';
  return `(?:${literally(token)}|[${listed.replace(/[\]^]/g, '\\$&')}]${letters})`;
}

function tokenSource(token) {
  if (token.startsWith('*')) return token.endsWith('/') ? ANY_FOLDERS : '.*';
  if (token === '?') return ANY_ONE;
  return token.startsWith('[') && token.length > 1 ? bracketSource(token) : literally(token);
}

const entrySource = (entry) => (byteText(plainEntry(entry)).match(TOKENS) ?? []).map(tokenSource).join('');

/** What matches the bytes of a path from the root that an entry of `secretFiles` names, itself or by a folder above it, in any case of an ASCII letter. */
const secretPattern = (secretFiles) => new RegExp(`^(?:${secretFiles.map(entrySource).join('|')})(?:/|$)`, 'is');

const secretPaths = (root, secret, env) => gitOutput(root, ['ls-files', '--cached', '--full-name', '-z'], env, { encoding: 'latin1' })
  .split('\0').filter((path) => path !== '' && secret.test(path));

/** Takes every file of `secretFiles` out of the index of `env`; throws when one is still in it. */
function takeOutSecrets(root, secretFiles, env) {
  const secret = secretPattern(secretFiles);
  const paths = secretPaths(root, secret, env);
  if (paths.length === 0) return;
  gitOutput(root, ['update-index', '--force-remove', '-z', '--stdin'], env, { input: Buffer.from(`${paths.join('\0')}\0`, 'latin1') });
  const left = secretPaths(root, secret, env).length;
  if (left > 0) throw new Error(`git update-index left files of secretFiles in the copy of the index: ${left}`);
}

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
    git(root, ['add', '--all', '--', '.'], env);
    if (secretFiles.length > 0) takeOutSecrets(root, secretFiles, env);
    return git(root, ['write-tree'], env);
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
