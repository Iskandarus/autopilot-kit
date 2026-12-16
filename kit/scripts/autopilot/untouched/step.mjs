// The step `untouched`: `save <agent id> [--worktree <path>]` before a read-only agent starts, `check <agent id>` after it returns; the record of one agent is <git common dir>/autopilot/untouched/<agent id>.json.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { run } from '../shell.mjs';

const RUN_STATE = '.autopilot/';

const READ_SETTINGS = [
  'core.quotepath=false',
  'core.fsmonitor=false',
  'status.showUntrackedFiles=all',
  'status.renames=false',
  'status.branch=false',
  'status.submoduleSummary=false',
  'diff.ignoreSubmodules=none',
];

const withSettings = (args) => [...READ_SETTINGS.flatMap((setting) => ['-c', setting]), ...args];

const isRunState = (line) => line.slice(3).startsWith(RUN_STATE);

/** The branch and the status lines of `folder`, without the run state of the main folder when `mainFolder`; null when git cannot read it. */
export function folderState(folder, { mainFolder = false } = {}) {
  const status = run('git', withSettings(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all']), { cwd: folder });
  const branch = run('git', withSettings(['branch', '--show-current']), { cwd: folder });
  if (!status.ok || !branch.ok) return null;
  const lines = status.stdout.split('\0').filter(Boolean);
  return { branch: branch.stdout.trim(), status: mainFolder ? lines.filter((line) => !isRunState(line)) : lines };
}

export const sameState = (a, b) => a.branch === b.branch && a.status.length === b.status.length && a.status.every((line, at) => line === b.status[at]);

const VALID_ID = /^[\w.-]+$/;

export const validId = (id) => typeof id === 'string' && VALID_ID.test(id) && id !== '.' && id !== '..';

/** The folder of the records, or null when git cannot name the common dir of `root`. */
export function recordsFolder(root) {
  const found = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root });
  return found.ok ? join(found.stdout.trim(), 'autopilot', 'untouched') : null;
}

export function writeRecord(folder, id, record) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${id}.json`), `${JSON.stringify(record, null, 2)}\n`);
}

/** The saved record of `id`, or null when there is none or it cannot be read. */
export function readRecord(folder, id) {
  try {
    return JSON.parse(readFileSync(join(folder, `${id}.json`), 'utf8'));
  } catch {
    return null;
  }
}

export const removeRecord = (folder, id) => rmSync(join(folder, `${id}.json`), { force: true });

const USAGE = 'Usage: untouched save <agent id> [--worktree <path>] | untouched check <agent id>.';

function savedFolders(root, worktrees) {
  return [{ path: root, mainFolder: true }, ...worktrees.map((path) => ({ path: resolve(path), mainFolder: false }))];
}

function worktreesOf(args) {
  const found = [];
  for (let at = 0; at < args.length; at += 1) if (args[at] === '--worktree') found.push(args[(at += 1)]);
  return found.filter(Boolean);
}

export async function saveStep({ root }, args) {
  const [id, ...rest] = args;
  if (!validId(id)) return { ok: false, reason: `Not an agent id: ${id}. ${USAGE}` };
  const records = recordsFolder(root);
  if (!records) return { ok: false, reason: `git cannot name the common dir of ${root}` };
  const folders = [];
  for (const folder of savedFolders(root, worktreesOf(rest))) {
    const state = folderState(folder.path, folder);
    if (!state) return { ok: false, reason: `git cannot read the folder ${folder.path}` };
    folders.push({ path: folder.path, mainFolder: folder.mainFolder, ...state });
  }
  writeRecord(records, id, { folders });
  return { ok: true, folders: folders.map((folder) => folder.path) };
}

export async function checkStep({ root }, args) {
  const [id] = args;
  if (!validId(id)) return { ok: false, changed: false, folders: [], reason: `Not an agent id: ${id}. ${USAGE}` };
  const records = recordsFolder(root);
  const record = records && readRecord(records, id);
  if (!record) return { ok: false, changed: false, folders: [], reason: `no record for agent ${id}` };
  removeRecord(records, id);
  const folders = [];
  for (const { path, mainFolder, branch, status } of record.folders) {
    const after = folderState(path, { mainFolder });
    if (!after) return { ok: false, changed: false, folders: [], reason: `git cannot read the folder ${path}` };
    if (!sameState({ branch, status }, after)) folders.push({ path, before: { branch, status }, after });
  }
  return { ok: folders.length === 0, changed: folders.length > 0, folders };
}

export async function untouchedStep(context, [action, ...args]) {
  if (action === 'save') return saveStep(context, args);
  if (action === 'check') return checkStep(context, args);
  return { ok: false, reason: USAGE };
}
