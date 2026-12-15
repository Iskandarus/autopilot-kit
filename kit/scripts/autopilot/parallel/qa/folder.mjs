// The qa-folder step: one long-lived worktree per tester group, detached at the commit under test, with the build cache kept between tasks.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { config } from '../../config/active.mjs';
import { copyUntracked, runStep } from '../worktrees.mjs';
import { worktreesDir, worktreesFolder } from '../worktrees/folder.mjs';
import { isRegistered, worktreeRecords } from '../worktrees/records.mjs';
import { GROUP } from '../../config/devices/lists.mjs';
import { run } from '../../shell.mjs';

export const DEVICE_GROUPS = [GROUP.DESKTOP, GROUP.MOBILE];

/** The tester groups of the project: Windows and Android always, the browser when `testers` names it. */
export const qaGroups = () => (config().testers[GROUP.BROWSER] ? [...DEVICE_GROUPS, GROUP.BROWSER] : DEVICE_GROUPS);
const COMMIT_NAME = /^[0-9A-Za-z][0-9A-Za-z._/-]*$/;

export const qaFolderPath = (root, group) => join(worktreesDir(root), `qa-${group}`);

const lastLine = (result) => (result.stderr || result.stdout).trim().split('\n').at(-1).slice(0, 300);

function resolveCommit(root, name) {
  if (!COMMIT_NAME.test(name ?? '')) return null;
  const found = run('git', ['rev-parse', '--verify', '--quiet', name], { cwd: root });
  if (!found.ok) return null;
  const sha = found.stdout.trim();
  return run('git', ['cat-file', '-t', sha], { cwd: root }).stdout.trim() === 'commit' ? sha : null;
}

function dependencyStamp(path, { files }, index) {
  const hashes = run('git', ['rev-parse', ...files.map((file) => `HEAD:${file}`)], { cwd: path });
  const where = run('git', ['rev-parse', '--git-path', index === 0 ? 'qa-pub-stamp' : `qa-pub-stamp-${index}`], { cwd: path });
  if (!hashes.ok || !where.ok) return null;
  return { file: resolve(path, where.stdout.trim()), value: hashes.stdout.trim() };
}

const stampCurrent = (stamp) => existsSync(stamp.file) && readFileSync(stamp.file, 'utf8') === stamp.value;

function unregistered(root, path) {
  try {
    return isRegistered(worktreeRecords(root), path) ? null : `${path} exists, and git of this project names no worktree there; the folder is left as it was.`;
  } catch (error) {
    return error.message;
  }
}

function place(root, path, head) {
  if (!existsSync(path)) {
    run('git', ['worktree', 'prune'], { cwd: root });
    mkdirSync(worktreesDir(root), { recursive: true });
    const added = run('git', ['worktree', 'add', '--detach', path, head], { cwd: root });
    return added.ok ? { created: true } : { failed: `git worktree add failed: ${lastLine(added)}` };
  }
  const foreign = unregistered(root, path);
  if (foreign) return { failed: foreign };
  const before = run('git', ['rev-parse', 'HEAD'], { cwd: path });
  if (!before.ok) return { failed: `${path} exists and is not a git worktree: ${lastLine(before)}` };
  const moved = run('git', ['checkout', '--detach', '--force', head], { cwd: path });
  if (!moved.ok) return { failed: `git checkout failed: ${lastLine(moved)}` };
  run('git', ['clean', '-fd'], { cwd: path });
  return { created: false };
}

function prepare(path, group) {
  for (const step of config().qa[group] ?? []) {
    if (existsSync(join(path, step.missing))) continue;
    const done = runStep(path, step);
    if (!done.ok) return `${step.name} failed: ${lastLine(done)}`;
  }
  for (const [index, dependency] of config().dependencies.entries()) {
    const stamp = dependencyStamp(path, dependency, index);
    if (stamp && stampCurrent(stamp)) continue;
    const got = runStep(path, dependency);
    if (!got.ok) return `${dependency.name} failed: ${lastLine(got)}`;
    if (stamp) writeFileSync(stamp.file, stamp.value);
  }
  return null;
}

export function qaFolderStep({ root }, [group, commit]) {
  if (!qaGroups().includes(group)) return { ok: false, reason: `Name a group: qa-folder <${qaGroups().join(', ')}> <commit>.` };
  const refused = worktreesFolder(root).reason;
  if (refused) return { ok: false, reason: refused };
  const fetched = run('git', ['fetch', 'origin'], { cwd: root });
  const head = resolveCommit(root, commit);
  if (!head) return { ok: false, reason: `The commit ${commit ?? ''} is not in the repository or on origin${fetched.ok ? '' : ` (git fetch origin failed: ${lastLine(fetched)})`}; the folder is left as it was.` };
  const path = qaFolderPath(root, group);
  const placed = place(root, path, head);
  if (placed.failed) return { ok: false, reason: placed.failed };
  copyUntracked(root, path);
  const failure = prepare(path, group);
  if (failure) return { ok: false, reason: failure, path, head };
  return { ok: true, created: placed.created, head, path };
}
