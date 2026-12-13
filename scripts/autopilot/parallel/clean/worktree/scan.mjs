// Finds what the clean step would remove, what it keeps and why, and what waits for a card to leave In test.

import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { STATUS, statusByIssue } from '../../project.mjs';
import { RECENT_MS, taskFolderName } from './guard.mjs';
import { cleanLayout, insideKey, pathKey } from './layout.mjs';
import { changedSince, treeBytes } from '../tree.mjs';

const hasGit = (path) => existsSync(join(path, '.git'));

const holdsWorktree = (layout, path) => layout.registered.some((record) => insideKey(record.key, pathKey(path)));

const statOrNull = (path, entryStat) => {
  try {
    return entryStat(path);
  } catch {
    return null;
  }
};

const namesOrEmpty = (folder, readDir) => {
  try {
    return readDir(folder);
  } catch {
    return [];
  }
};

function topLevel(layout, now, stat, entryStat, readDir) {
  const found = { listed: [], kept: [] };
  if (!existsSync(layout.dir)) return found;
  for (const name of namesOrEmpty(layout.dir, readDir).sort()) {
    const path = join(layout.dir, name);
    const own = statOrNull(path, entryStat);
    if (!own) continue;
    if (own.isSymbolicLink()) found.kept.push({ path, reason: 'unknown' });
    else if (own.isFile()) {
      if (!name.startsWith('.')) found.listed.push({ path, kind: 'file', bytes: own.size });
    } else if (own.isDirectory() && !layout.isRegistered(path) && !hasGit(path) && pathKey(path) !== layout.rootKey) {
      if (holdsWorktree(layout, path)) found.kept.push({ path, reason: 'holds a worktree' });
      else if (!taskFolderName(name, layout.roles)) found.kept.push({ path, reason: 'unknown' });
      else if (changedSince(path, now - RECENT_MS, stat)) found.kept.push({ path, reason: 'recent' });
      else found.listed.push({ path, kind: 'folder', bytes: treeBytes(path, stat) });
    }
  }
  return found;
}

const staleRecords = (layout) => layout.registered
  .filter((record) => record.key !== layout.rootKey && !record.locked && !existsSync(record.path))
  .map((record) => ({ path: record.path, kind: 'record', bytes: 0 }));

function cacheEntries(layout, entryStat, readDir) {
  const entries = [];
  for (const qa of layout.qaFolders) {
    for (const cache of layout.caches) {
      const folder = layout.cachePath(qa, cache);
      const folderStat = statOrNull(folder, entryStat);
      if (!folderStat || !folderStat.isDirectory()) continue;
      const named = [];
      for (const name of namesOrEmpty(folder, readDir)) {
        const path = join(folder, name);
        const own = statOrNull(path, entryStat);
        if (own) named.push({ path, mtime: own.mtimeMs });
      }
      named.sort((a, b) => b.mtime - a.mtime || (a.path < b.path ? -1 : 1));
      for (const { path } of named.slice(1)) entries.push({ path, kind: 'cache' });
    }
  }
  return entries;
}

function cachesWaitingReason(context) {
  try {
    const cards = [...(context.statuses ?? statusByIssue)(context.root).values()];
    return cards.some((card) => card.status === STATUS.test) ? 'a card is in In test' : null;
  } catch {
    return 'the board is not readable';
  }
}

export function scan(context) {
  const layout = cleanLayout(context.root);
  const stat = context.stat ?? lstatSync;
  const entryStat = context.entryStat ?? lstatSync;
  const readDir = context.readDir ?? readdirSync;
  const { listed, kept } = topLevel(layout, context.now ?? Date.now(), stat, entryStat, readDir);
  const entries = cacheEntries(layout, entryStat, readDir);
  const waiting = entries.length > 0 ? cachesWaitingReason(context) : null;
  const sized = waiting ? [] : entries.map((entry) => ({ ...entry, bytes: treeBytes(entry.path, stat) }));
  return {
    layout,
    listed: [...listed, ...staleRecords(layout), ...sized],
    kept,
    pending: waiting ? entries.map(({ path }) => ({ path, reason: waiting })) : [],
  };
}
