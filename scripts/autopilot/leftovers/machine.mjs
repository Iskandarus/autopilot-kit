// The protected paths of the machine the removal line is built on: its real paths and links, read without following one, and the folders git registers for the project.

import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { worktreeRecords } from '../parallel/worktrees/records.mjs';
import { run } from '../shell.mjs';
import { protectionGuard } from './protected.mjs';

const readReal = (value) => {
  try {
    return realpathSync.native(value);
  } catch {
    return value;
  }
};

const lstatOf = (value) => {
  try {
    return lstatSync(value);
  } catch {
    return null;
  }
};

const childrenOf = (folder) => {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
};

const isLink = (value) => lstatOf(value)?.isSymbolicLink() === true;

/** Whether anything under `folder` is a link or junction, walked with lstat and never through a link. */
export function holdsLink(folder) {
  if (lstatOf(folder)?.isDirectory() !== true) return false;
  return childrenOf(folder).some((name) => {
    const inner = path.join(folder, name);
    const stat = lstatOf(inner);
    return stat !== null && (stat.isSymbolicLink() || (stat.isDirectory() && holdsLink(inner)));
  });
}

function insideRepository(cwd) {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, '.git'))) return true;
    if (path.dirname(dir) === dir) return false;
  }
}

function commonDir(cwd) {
  const found = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd });
  if (!found.ok) throw new Error(`git rev-parse failed: ${(found.stderr || found.stdout).trim().split('\n').at(-1)}`);
  return path.resolve(found.stdout.trim());
}

/** The main folder, the registered worktrees and the git folder of the repository `cwd` lies in; none outside a repository, a refusal when git cannot read them inside one. */
export function projectFolders(cwd) {
  try {
    const records = worktreeRecords(cwd);
    return { main: records[0]?.path ?? null, worktrees: records.map((record) => record.path), gitDir: commonDir(cwd) };
  } catch (error) {
    if (insideRepository(cwd)) throw new Error(`the worktrees of the repository at ${cwd} cannot be read (${error.message}); nothing is printed`);
    return { main: null, worktrees: [], gitDir: null };
  }
}

/** The guard of the machine the command runs on: its home, ledger folders, project folders, the paths of entries not taken, real paths and links. */
export const machineGuard = ({ os, platform, home, env, cwd, others = [] }) => protectionGuard({ os, platform, home, env, others, ...projectFolders(cwd), realpath: readReal, isLink, holdsLink });
