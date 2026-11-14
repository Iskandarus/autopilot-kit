// Removes the subagent transcripts, tool results and task outputs of one session; refuses any link from the base folder itself down to what it removes, and skips files in use.

import { lstatSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { PLAIN_ID, projectsFolder, tempFolder } from '../../analyze/read/folders.mjs';

export const IN_USE = new Set(['EBUSY', 'EPERM', 'EACCES']);
const onWindows = process.platform === 'win32';
const samePath = (one, other) => (onWindows ? one.toLowerCase() === other.toLowerCase() : one === other);

export function sessionTargets(mainFolder, session, { home = homedir(), temp = tmpdir() } = {}) {
  const projects = projectsFolder(mainFolder, home);
  const tasks = tempFolder(mainFolder, temp);
  return [
    projects && { base: dirname(projects), target: join(projects, session, 'subagents') },
    projects && { base: dirname(projects), target: join(projects, session, 'tool-results') },
    tasks && { base: dirname(tasks), target: join(tasks, session, 'tasks') },
  ].filter(Boolean);
}

export function linkOnTheWay(base, target) {
  const parts = relative(base, target).split(sep);
  const path = (count) => join(base, ...parts.slice(0, count));
  for (let count = 0; count <= parts.length; count += 1) {
    const entry = lstatSync(path(count), { throwIfNoEntry: false });
    if (!entry) return { missing: true };
    if (entry.isSymbolicLink() || !entry.isDirectory()) return { link: path(count) };
  }
  return samePath(realpathSync(target), join(realpathSync(base), ...parts)) ? {} : { link: target };
}

function removeTree(folder, unlink, busy) {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    const entry = lstatSync(path);
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      removeTree(path, unlink, busy);
      continue;
    }
    try {
      unlink(path);
    } catch (error) {
      if (!IN_USE.has(error.code)) throw error;
      busy.push(path);
    }
  }
  try {
    rmdirSync(folder);
  } catch (error) {
    if (error.code !== 'ENOTEMPTY' && !IN_USE.has(error.code)) throw error;
  }
}

export function clearSession(mainFolder, session, { unlink = unlinkSync, home, temp } = {}) {
  if (typeof session !== 'string' || !PLAIN_ID.test(session)) {
    return { ok: false, reason: `"${session}" is not a plain session id: nothing was deleted.` };
  }
  const removed = [];
  const refused = [];
  const busy = [];
  for (const { base, target } of sessionTargets(mainFolder, session, { home, temp })) {
    const { missing, link } = linkOnTheWay(base, target);
    if (missing) continue;
    if (link) {
      if (!refused.includes(link)) refused.push(link);
      continue;
    }
    removeTree(target, unlink, busy);
    removed.push(target);
  }
  if (refused.length > 0) return { ok: false, removed, busy, reason: `A link or not a plain folder on the way, left as it is: ${refused.join(', ')}.` };
  return { ok: true, session, removed, busy };
}
