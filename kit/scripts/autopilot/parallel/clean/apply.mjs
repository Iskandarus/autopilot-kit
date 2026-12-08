// Removes what a scan listed, after every item has passed its guard; a record goes with git worktree prune, everything else with fs.rmSync.

import { rmSync } from 'node:fs';
import { run } from '../../shell.mjs';
import { refusal } from './worktree/guard.mjs';

const REMOVE_OPTIONS = { recursive: true, force: true, maxRetries: 3 };

export function refusals(items, layout) {
  return items.flatMap((item) => {
    const reason = refusal(item, layout);
    return reason ? [{ path: item.path, reason }] : [];
  });
}

export function applyPlan(items, layout, remove = rmSync) {
  const refused = refusals(items, layout);
  if (refused.length > 0) return { ok: false, refused, removed: [], failed: [], freedBytes: 0 };
  const removed = [];
  const failed = [];
  let freedBytes = 0;
  for (const item of items.filter(({ kind }) => kind !== 'record')) {
    try {
      remove(item.path, REMOVE_OPTIONS);
      removed.push(item.path);
      freedBytes += item.bytes;
    } catch (error) {
      failed.push({ path: item.path, reason: error.message.slice(0, 300) });
    }
  }
  const records = items.filter(({ kind }) => kind === 'record');
  if (records.length > 0) {
    const pruned = run('git', ['worktree', 'prune'], { cwd: layout.root });
    if (pruned.ok) removed.push(...records.map(({ path }) => path));
    else failed.push(...records.map(({ path }) => ({ path, reason: 'git worktree prune failed' })));
  }
  return { ok: failed.length === 0, refused: [], removed, failed, freedBytes };
}
