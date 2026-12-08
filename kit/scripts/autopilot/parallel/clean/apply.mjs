// Removes what a scan listed, after every item has passed its guard; a record goes with git worktree prune, everything else with fs.rmSync, and a removed ledger path loses its entry and those of the listed paths inside it.

import { rmSync } from 'node:fs';
import { run } from '../../shell.mjs';
import { dropRemoved } from './ledger/drop.mjs';
import { refusal } from './worktree/guard.mjs';

const REMOVE_OPTIONS = { recursive: true, force: true, maxRetries: 3 };

export function refusals(items, layout) {
  return items.flatMap((item) => {
    const reason = refusal(item, layout);
    return reason ? [{ path: item.path, reason }] : [];
  });
}

const ledgerRefusals = (ledger) => (ledger?.listed ?? []).flatMap((item) => {
  const reason = ledger.guard(item.path);
  return reason ? [{ path: item.path, reason }] : [];
});

/** Removes `items` of the worktree folder and the `listed` paths of `ledger` (a scan of the ledger, or null to leave it); nothing at all when one is refused. */
export function applyPlan(items, layout, remove = rmSync, ledger = null) {
  const refused = [...refusals(items, layout), ...ledgerRefusals(ledger)];
  if (refused.length > 0) return { ok: false, refused, removed: [], failed: [], freedBytes: 0 };
  const removed = [];
  const failed = [];
  let freedBytes = 0;
  const ledgerItems = ledger?.listed ?? [];
  for (const item of [...items.filter(({ kind }) => kind !== 'record'), ...ledgerItems]) {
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
  const fromLedger = ledgerItems.filter(({ path }) => removed.includes(path)).flatMap(({ path, inner = [] }) => [path, ...inner]);
  const ledgerReason = fromLedger.length > 0 ? dropRemoved(ledger.file, fromLedger) : null;
  return { ok: failed.length === 0, refused: [], removed, failed, freedBytes, ...(ledgerReason ? { ledgerReason } : {}) };
}
