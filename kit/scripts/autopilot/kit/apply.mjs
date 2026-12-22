// Carries out a checked plan as one change: each file is written beside its place and renamed over it, and a failure puts back every file it touched.

import * as nodeFs from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { Refusal } from './git.mjs';
import { linkCause } from './in-way/refusal.mjs';

/** A failed change whose undo steps did not all succeed, so the project is not as it was. */
export class UndoFailed extends Error {
  constructor(cause, failed) {
    super(`${cause.message}; could not ${failed.join('; ')}`, { cause });
    this.failed = failed;
  }
}

function missingFolders(fs, folder) {
  const missing = [];
  for (let at = folder; !fs.existsSync(at) && dirname(at) !== at; at = dirname(at)) missing.push(at);
  return missing;
}

function removeFolder(fs, folder) {
  try {
    fs.rmdirSync(folder);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function refuseChanged(fs, target, { path, planned }) {
  if (planned === undefined) return;
  const bytes = fs.existsSync(target) ? fs.readFileSync(target) : null;
  const same = bytes === null || planned === null ? bytes === planned : bytes.equals(planned);
  if (!same) throw new Error(`${path} changed while the kit ran: run the command again`);
}

/** Writes one file of the plan; an item with `planned`, the bytes the plan read or null for no file, is written only while the disk still holds them. */
function writeOne(fs, root, { path, bytes, executable, planned }, backup, undo) {
  const target = join(root, path);
  const folders = missingFolders(fs, dirname(target));
  for (const folder of folders.toReversed()) undo.push({ name: `remove the folder ${relative(root, folder).split(sep).join('/')}`, run: () => removeFolder(fs, folder) });
  fs.mkdirSync(dirname(target), { recursive: true });
  const existed = fs.existsSync(target);
  if (existed) fs.copyFileSync(target, backup);
  const staged = `${target}.kit-${process.pid}.tmp`;
  try {
    fs.writeFileSync(staged, bytes, { mode: executable ? 0o755 : 0o644 });
    refuseChanged(fs, target, { path, planned });
    fs.renameSync(staged, target);
  } catch (error) {
    fs.rmSync(staged, { force: true });
    throw error;
  }
  undo.push(existed ? { name: `put back ${path}`, run: () => fs.copyFileSync(backup, target) } : { name: `remove ${path}`, run: () => fs.unlinkSync(target) });
}

/** Removes one file of the plan, with `planned` only while the disk still holds those bytes. */
function removeOne(fs, root, { path, planned }, backup, undo) {
  const target = join(root, path);
  if (fs.existsSync(target)) fs.copyFileSync(target, backup);
  refuseChanged(fs, target, { path, planned });
  fs.unlinkSync(target);
  undo.push({
    name: `put back ${path}`,
    run: () => {
      fs.mkdirSync(dirname(target), { recursive: true });
      fs.copyFileSync(backup, target);
    },
  });
}

function pruneEmpty(fs, root, folder) {
  for (let at = folder; relative(root, at) !== '' && !relative(root, at).startsWith(`..${sep}`); at = dirname(at)) {
    if (fs.readdirSync(at).length > 0) return;
    fs.rmdirSync(at);
  }
}

/** The first part of `path` that is a symlink in `root`, or null. */
export function symlinkOnTheWay(fs, root, path) {
  const segments = path.split('/');
  for (let count = 1; count <= segments.length; count += 1) {
    const reached = segments.slice(0, count).join('/');
    try {
      if (fs.lstatSync(join(root, reached)).isSymbolicLink()) return reached;
    } catch {
      return null;
    }
  }
  return null;
}

function refuseSymlinks(fs, root, paths) {
  const problems = [];
  for (const path of paths) {
    const link = symlinkOnTheWay(fs, root, path);
    if (link) problems.push(linkCause(path, link));
  }
  if (problems.length > 0) throw new Refusal(problems);
}

/** Applies `plan` to `root`, keeping the files it replaces in `backups` until it is done; a removal is a path or `{path, planned}`, and `fs` is replaced only by tests. */
export function applyPlan(root, plan, backups, fs = nodeFs) {
  const removes = plan.removes.map((item) => (typeof item === 'string' ? { path: item } : item));
  refuseSymlinks(fs, root, [...plan.writes, ...removes].map(({ path }) => path));
  const undo = [];
  try {
    plan.writes.forEach((item, index) => writeOne(fs, root, item, join(backups, `write-${index}`), undo));
    removes.forEach((item, index) => removeOne(fs, root, item, join(backups, `remove-${index}`), undo));
  } catch (error) {
    const failed = [];
    for (const step of undo.reverse()) {
      try {
        step.run();
      } catch (undoError) {
        failed.push(`${step.name} (${undoError.code ?? undoError.message})`);
      }
    }
    throw failed.length > 0 ? new UndoFailed(error, failed) : error;
  }
  for (const { path } of removes) {
    try {
      pruneEmpty(fs, root, dirname(join(root, path)));
    } catch {}
  }
}
