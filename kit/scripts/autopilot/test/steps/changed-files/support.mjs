// The fixture of the changed-files cases: a gate world over real repositories whose files git checks out with CRLF, a quick check that changes the worktree, and a catcher of standard error.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { logEvent } from '../../../run/events.mjs';
import { startJournal } from '../../../run/journal.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { BRANCH, ISSUE, PR } from '../ready/support.mjs';
import { modeWorld } from '../run-on/support.mjs';

export const FILE = 'api/generated.py';
export const FORM = 'check-repo-form';
export const RUFF = 'ruff check .';

export const gitRaw = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
export const gitIn = (cwd, ...args) => gitRaw(cwd, ...args).trim();

const write = (folder, path, text) => {
  mkdirSync(join(folder, path, '..'), { recursive: true });
  writeFileSync(join(folder, path), text);
};

const checkOutAgain = (folder, path) => {
  rmSync(join(folder, path));
  gitIn(folder, 'checkout', '--', path);
};

/** Whether `path` of `folder` holds CRLF on disk. */
export const hasCrlf = (folder, path) => readFileSync(join(folder, path), 'latin1').includes('\r\n');

/** Rewrites `path` of `folder` with LF and the same text. */
export const rewriteWithLf = (folder, path = FILE) => writeFileSync(join(folder, path), readFileSync(join(folder, path), 'latin1').replace(/\r\n/g, '\n'), 'latin1');

/** What `git status --porcelain` lists in `folder`, line by line, untrimmed. */
export const statusOf = (folder) => gitRaw(folder, 'status', '--porcelain').split('\n').filter(Boolean);

function startRepository(root, { attributes, autocrlf }) {
  mkdirSync(root, { recursive: true });
  gitIn(root, 'init', '-q');
  gitIn(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  const settings = [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.safecrlf', 'false'], ['status.showUntrackedFiles', 'normal'], ['core.autocrlf', autocrlf]];
  for (const [key, value] of settings) gitIn(root, 'config', key, value);
  appendFileSync(join(root, gitIn(root, 'rev-parse', '--git-path', 'info/exclude')), '.autopilot/\n');
  write(root, '.gitattributes', `${attributes}raw.txt -text\n`);
  write(root, FILE, 'GENERATED = 1\n');
  write(root, 'api/x.py', 'A = 1\n');
  write(root, 'raw.txt', 'one\ntwo\n');
  gitIn(root, 'add', '-A');
  gitIn(root, 'commit', '-q', '-m', 'Start');
}

/**
 * The world of `modeWorld({ runOn })` over real git: the main folder and the worktree of the task hold `api/generated.py` checked out with CRLF, from `.gitattributes` or from `autocrlf`, and the worktree is one commit ahead of origin/main.
 * Answers it with `main`, `worktree`, `head` and `logs()`, the text of every log the gate wrote.
 */
export async function realWorld({ runOn = 'hybrid', attributes = '* text eol=crlf\n', autocrlf = 'false' } = {}) {
  const world = await modeWorld({ runOn }, { world: { begun: false } });
  const { root } = world.context;
  startRepository(root, { attributes, autocrlf });
  const origin = join(root, '..', 'origin.git');
  gitIn(root, 'clone', '-q', '--bare', root, origin);
  gitIn(root, 'remote', 'add', 'origin', origin);
  gitIn(root, 'fetch', '-q', 'origin');
  gitIn(root, 'branch', '-q', '-u', 'origin/main', 'main');
  gitIn(root, 'worktree', 'add', '-q', '-b', BRANCH, world.worktree);
  write(world.worktree, 'api/y.py', 'B = 1\n');
  gitIn(world.worktree, 'add', '-A');
  gitIn(world.worktree, 'commit', '-q', '-m', 'Add y');
  checkOutAgain(root, FILE);
  const head = gitIn(world.worktree, 'rev-parse', 'HEAD');
  world.github.realGit = true;
  world.github.pulls[PR].head = head;
  logEvent(root, 'begin', { issue: ISSUE, branch: BRANCH, worktree: world.worktree }, startJournal(root));
  const logFolder = join(gitIn(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'autopilot', 'logs');
  return {
    ...world,
    main: root,
    head,
    recordFile: () => join(gitIn(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'autopilot', 'checks', `${ISSUE}.json`),
    logs: () => readdirSync(logFolder).map((name) => readFileSync(join(logFolder, name), 'utf8')).join(''),
  };
}

/** Asserts that `folder` holds `FILE` with CRLF, then rewrites it with LF and asserts that git lists it as modified though it would commit the same text. */
export function rewriteAndProve(folder) {
  assert.equal(hasCrlf(folder, FILE), true, 'git checked the file out with CRLF');
  assert.deepEqual(statusOf(folder), []);
  rewriteWithLf(folder);
  assert.equal(hasCrlf(folder, FILE), false);
  assert.deepEqual(statusOf(folder), [` M ${FILE}`]);
}

/** Makes every `ruff check .` of the world call `act` first; answers the function that puts the runner back. */
export function onRuff(act) {
  let inner = null;
  inner = replaceRunner((command, args, options = {}) => {
    if (command === 'ruff') act();
    return inner(command, args, options);
  });
  return () => replaceRunner(inner);
}

/** Collects what is written to standard error while `t` runs. */
export function catchStderr(t) {
  const written = [];
  t.mock.method(process.stderr, 'write', (chunk) => {
    written.push(String(chunk));
    return true;
  });
  return written;
}
