// Turns a fetched tag into the writes and removals of an install or an update, after every check; any failed check refuses the whole change.

import * as nodeFs from 'node:fs';
import { matchesPattern } from '../config/patterns.mjs';
import { symlinkOnTheWay } from './apply.mjs';
import { Refusal } from './git.mjs';
import { heldByGit } from './in-way/held.mjs';
import { askedAbout, linkCause, ownedCause, refuseInTheWay, replacedOf } from './in-way/refusal.mjs';
import { caseRenames, folded } from './in-way/respelled.mjs';
import { alreadyThere, changedInProject, diskReader, judged } from './in-way/survey.mjs';
import { MCP_FILE, mcpBytes } from './seed/mcp.mjs';
import { ignoreStateFolder } from './seed/state-folder.mjs';
import { AGENTS_FOLDER, KIT_AGENT, LOCK_FILE, ignoredByGit, lockBytes, onDisk, ownedPatterns, sameContent, teamRecordPaths } from './project.mjs';

const write = (path, entry, planned) => ({ path, bytes: entry.bytes, executable: entry.mode === '100755', planned });

const ownedBy = (pattern, path) => matchesPattern(folded(pattern), folded(path)) && !(path === KIT_AGENT && pattern === AGENTS_FOLDER);

/** Answers whether the project owns a path, in any case of its letters. */
function ownership(root) {
  const patterns = ownedPatterns(root);
  const team = new Set(teamRecordPaths(root).map(folded));
  return (path) => team.has(folded(path)) || patterns.some((pattern) => ownedBy(pattern, path));
}

const shippedOwned = (kit, owns) => [...kit.keys()].filter(owns);

function ignoredKitFiles(root, paths) {
  return ignoredByGit(root, [...paths]).map(({ path, rule }) => `${path} of the kit is ignored by git in the project (${rule}): the project's .gitignore must keep it`);
}

function addLock(plan, { source, tag, fetched }) {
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
  const problems = shippedOwned(fetched.kit, ownership(root)).map(ownedCause);
  const isHeld = heldByGit(root, [...fetched.kit.keys()]);
  const plan = { writes: [], removes: [], notes: [], report: { written: [], replaced: [], seeded: [], kept: [] } };
  for (const [path, entry] of fetched.kit) {
    const disk = onDisk(root, path);
    if (disk.kind === 'file' && sameContent(disk.bytes, entry.hash)) continue;
    const link = symlinkOnTheWay(nodeFs, root, path);
    if (link) problems.push(linkCause(path, link));
    else if (disk.kind === 'other') problems.push(`${path} is a folder or lies under a file in the project`);
    else if (disk.kind === 'file' && !isHeld(path, disk.bytes)) problems.push(`${path} is already in the project with changes git does not hold`);
    else {
      plan.writes.push(write(path, entry, disk.bytes ?? null));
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
  ignoreStateFolder(root, plan, problems);
  problems.push(...ignoredKitFiles(root, fetched.kit.keys()));
  if (problems.length > 0) throw new Refusal(problems);
  return addLock(plan, target);
}

const asOwned = (path) => ({ path, kind: 'project-owned' });

/** The causes of the paths a plan touches behind a symlink, but for the files in the way, which have their own. */
function linkCauses(root, plan, entries, fs = nodeFs) {
  const inTheWay = new Set(entries.map(({ path }) => path));
  const touched = [...plan.writes, ...plan.removes].map(({ path }) => path).filter((path) => !inTheWay.has(path));
  return touched.map((path) => [path, symlinkOnTheWay(fs, root, path)]).filter(([, link]) => link).map(([path, link]) => linkCause(path, link));
}

/** What `read` answers, or `fallback` with the causes of its refusal added to `others`. */
function orCauses(others, fallback, read) {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    others.push(...error.causes);
    return fallback;
  }
}

/** The writes that bring the files `entries` names back to the tag the lock holds, from the kit `fetchKit` answers. */
function putBack(entries, { lock, tag, fetchKit, diskAt }) {
  const kit = fetchKit();
  const moved = entries.filter(({ path }) => kit.get(path)?.hash !== lock.files[path]);
  if (moved.length > 0) throw new Refusal(moved.map(({ path }) => `the tag ${tag} does not hold ${path} as ${LOCK_FILE} names it`));
  return entries.map(({ path }) => write(path, kit.get(path), diskAt(path).bytes ?? null));
}

/** The change of a run at the tag the lock already holds: the line that ignores the state folder and the kit files the project edited or removed, once allowed or when a tag shipped their bytes; `offers` says to refuse as well over what would stop the permission. */
export function planSameTag(root, { lock, tag, allowed, offers, compare, fetchKit }) {
  const diskAt = diskReader(root);
  const shipped = new Map(Object.entries(lock.files));
  const plan = { writes: [], removes: [], notes: [], replaced: [] };
  const others = [];
  const found = changedInProject(shipped, diskAt);
  const owns = found.length > 0 ? orCauses(others, () => false, () => ownership(root)) : null;
  const entries = judged(root, [...found.filter(({ path }) => owns(path)).map(({ path }) => asOwned(path)), ...found], { shipped, keeps: owns, diskAt, compare });
  ignoreStateFolder(root, plan, others);
  others.push(...linkCauses(root, plan, entries));
  const mayWrite = found.length > 0 && (offers || askedAbout(entries).length === 0);
  if (mayWrite) others.push(...ignoredKitFiles(root, shipped.keys()));
  const supplies = mayWrite && others.length === 0 && entries.every(({ blockedBy }) => !blockedBy);
  const writes = supplies ? orCauses(others, [], () => putBack(entries, { lock, tag, fetchKit, diskAt })) : [];
  refuseInTheWay({ found, entries, others, allowed });
  plan.writes.unshift(...writes);
  plan.replaced = replacedOf(entries);
  return plan;
}

function planKitWrites(plan, { fetched, locked, diskAt }) {
  for (const [path, entry] of fetched.kit) {
    const disk = diskAt(path);
    const before = locked.get(path);
    const changed = before !== undefined && before !== entry.hash;
    if (changed || disk.kind !== 'file' || !sameContent(disk.bytes, entry.hash)) plan.writes.push(write(path, entry, disk.bytes ?? null));
    if (changed) plan.report.changed.push(path);
    else if (before === undefined) plan.report.added.push(path);
  }
}

function planDropped(plan, { fetched, locked, diskAt, keeps }) {
  for (const path of locked.keys()) {
    if (fetched.kit.has(path)) continue;
    if (keeps(path)) {
      plan.report.released.push(path);
      continue;
    }
    plan.report.removed.push(path);
    if (diskAt(path).kind !== 'absent') plan.removes.push({ path, planned: diskAt(path).bytes });
  }
}

/** The change of an update to another tag; a file renamed only by letter case is read as absent under its new name, so the plan is the same on a disk that ignores the case. */
export function planUpdate(root, target) {
  const { fetched, lock, allowed, compare, fs = nodeFs } = target;
  const owns = ownership(root);
  const keeps = (path) => fetched.seeds.has(path) || owns(path);
  const locked = new Map(Object.entries(lock.files));
  const shipped = new Map([...fetched.kit].map(([path, entry]) => [path, entry.hash]));
  const renamed = caseRenames(root, { dropped: [...locked.keys()].filter((path) => !shipped.has(path) && !keeps(path)), added: [...shipped.keys()].filter((path) => !locked.has(path)), fs });
  const newNames = new Set(renamed.map(({ to }) => to));
  const readAt = diskReader(root, fs);
  const diskAt = (path) => (newNames.has(path) ? { kind: 'absent' } : readAt(path));
  const found = [...shippedOwned(fetched.kit, owns).map(asOwned), ...changedInProject(locked, diskAt), ...alreadyThere(locked, shipped, diskAt)];
  const entries = judged(root, found, { shipped, keeps, diskAt, compare, fs });
  const plan = { writes: [], removes: [], renamed, notes: [], replaced: replacedOf(entries), report: { changed: [], added: [], removed: [], released: [] } };
  planKitWrites(plan, { fetched, locked, diskAt });
  planDropped(plan, { fetched, locked, diskAt, keeps });
  const others = [];
  ignoreStateFolder(root, plan, others);
  others.push(...ignoredKitFiles(root, fetched.kit.keys()));
  addLock(plan, target);
  others.push(...linkCauses(root, plan, entries, fs));
  refuseInTheWay({ found, entries, others, allowed });
  return plan;
}
