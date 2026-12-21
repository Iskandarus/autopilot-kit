// Turns a fetched tag into the writes and removals of an install or an update, after every check; any failed check refuses the whole change.

import { matchesPattern } from '../config/patterns.mjs';
import { Refusal } from './git.mjs';
import { MCP_FILE, mcpBytes } from './seed/mcp.mjs';
import { ignoreStateFolder } from './seed/state-folder.mjs';
import { AGENTS_FOLDER, KIT_AGENT, LOCK_FILE, committedClean, ignoredByGit, lockBytes, onDisk, ownedPatterns, sameContent, teamRecordPaths } from './project.mjs';

/** A cause of a refusal that is a kit file edited or removed in the project. */
class KitFileChanged extends String {}

export const isKitFileChanged = (cause) => cause instanceof KitFileChanged;

const write = (path, entry) => ({ path, bytes: entry.bytes, executable: entry.mode === '100755' });

const ownedBy = (pattern, path) => matchesPattern(pattern, path) && !(path === KIT_AGENT && pattern === AGENTS_FOLDER);

function projectOwned(root, kit) {
  const owned = ownedPatterns(root);
  const team = new Set(teamRecordPaths(root));
  const problems = [];
  for (const path of kit.keys()) {
    if (team.has(path) || owned.some((pattern) => ownedBy(pattern, path))) problems.push(`the kit ships ${path}, which the project owns`);
  }
  return problems;
}

function ignoredKitFiles(root, kit) {
  return ignoredByGit(root, [...kit.keys()]).map(({ path, rule }) => `${path} of the kit is ignored by git in the project (${rule}): the project's .gitignore must keep it`);
}

function finish(root, problems, plan, { source, tag, fetched }) {
  ignoreStateFolder(root, plan, problems);
  problems.push(...ignoredKitFiles(root, fetched.kit));
  if (problems.length > 0) throw new Refusal(problems);
  const files = Object.fromEntries([...fetched.kit].map(([path, entry]) => [path, entry.hash]));
  plan.writes.push({ path: LOCK_FILE, bytes: lockBytes({ source, tag, commit: fetched.commit, files }), executable: false });
  return plan;
}

function seedMcp(root, plan, problems) {
  const disk = onDisk(root, MCP_FILE);
  if (disk.kind === 'other') problems.push(`${MCP_FILE} is a folder or lies under a file in the project`);
  else if (disk.kind === 'file') plan.report.kept.push(MCP_FILE);
  else {
    plan.writes.push({ path: MCP_FILE, bytes: mcpBytes(root), executable: false });
    plan.report.seeded.push(MCP_FILE);
  }
}

export function planInstall(root, target) {
  const { fetched } = target;
  const problems = projectOwned(root, fetched.kit);
  const clean = committedClean(root);
  const plan = { writes: [], removes: [], notes: [], report: { written: [], replaced: [], seeded: [], kept: [] } };
  for (const [path, entry] of fetched.kit) {
    const disk = onDisk(root, path);
    if (disk.kind === 'other') problems.push(`${path} is a folder or lies under a file in the project`);
    else if (disk.kind === 'file' && sameContent(disk.bytes, entry.hash)) continue;
    else if (disk.kind === 'file' && !clean.has(path)) problems.push(`${path} is already in the project with changes git does not hold`);
    else {
      plan.writes.push(write(path, entry));
      plan.report[disk.kind === 'file' ? 'replaced' : 'written'].push(path);
    }
  }
  for (const [path, entry] of fetched.seeds) {
    const disk = onDisk(root, path);
    if (disk.kind === 'other') problems.push(`${path} is a folder or lies under a file in the project`);
    else if (disk.kind === 'file') plan.report.kept.push(path);
    else {
      plan.writes.push(write(path, entry));
      plan.report.seeded.push(path);
    }
  }
  seedMcp(root, plan, problems);
  return finish(root, problems, plan, target);
}

/** Why the project's kit files are not the ones the lock holds: one line per file removed or edited. */
function lockProblems(root, lock) {
  const problems = [];
  for (const [path, hash] of Object.entries(lock.files)) {
    const disk = onDisk(root, path);
    if (disk.kind === 'absent') problems.push(new KitFileChanged(`${path} of the kit was removed in the project`));
    else if (disk.kind !== 'file' || !sameContent(disk.bytes, hash)) problems.push(new KitFileChanged(`${path} of the kit was edited in the project: its hash differs from the lock`));
  }
  return problems;
}

/** The change of a run at the tag the lock already holds: nothing of the kit, only the line that ignores its state folder. */
export function planSameTag(root, lock) {
  const problems = lockProblems(root, lock);
  const plan = { writes: [], removes: [], notes: [] };
  ignoreStateFolder(root, plan, problems);
  if (problems.length > 0) throw new Refusal(problems);
  return plan;
}

export function planUpdate(root, target) {
  const { fetched, lock } = target;
  const problems = [...projectOwned(root, fetched.kit), ...lockProblems(root, lock)];
  const plan = { writes: [], removes: [], notes: [], report: { changed: [], added: [], removed: [], released: [] } };
  for (const [path, entry] of fetched.kit) {
    const locked = lock.files[path];
    if (locked !== undefined) {
      if (locked === entry.hash) continue;
      plan.writes.push(write(path, entry));
      plan.report.changed.push(path);
      continue;
    }
    const disk = onDisk(root, path);
    if (disk.kind === 'other') problems.push(`${path} is a folder or lies under a file in the project`);
    else if (disk.kind === 'file' && !sameContent(disk.bytes, entry.hash)) problems.push(`${path} is new in the kit and already a file of the project`);
    else {
      if (disk.kind === 'absent') plan.writes.push(write(path, entry));
      plan.report.added.push(path);
    }
  }
  for (const path of Object.keys(lock.files)) {
    if (fetched.kit.has(path)) continue;
    if (fetched.seeds.has(path)) plan.report.released.push(path);
    else {
      plan.removes.push(path);
      plan.report.removed.push(path);
    }
  }
  return finish(root, problems, plan, target);
}
