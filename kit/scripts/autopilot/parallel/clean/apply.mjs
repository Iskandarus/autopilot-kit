// Removes what a scan listed, after every item has passed its guard; a record goes with git worktree prune, everything else with fs.rmSync; a removed ledger path loses its scanned entry and those of the listed paths inside it, and one whose removal failed is marked refused and loses the scanned entries inside it whose paths are gone.

import { rmSync } from 'node:fs';
import { run } from '../../shell.mjs';
import { refusalReason, settleLedger } from './ledger/settle.mjs';
import { refusal } from './worktree/guard.mjs';

const REMOVE_OPTIONS = { recursive: true, force: true, maxRetries: 3 };

export function refusals(items, layout, guardStat) {
  return items.flatMap((item) => {
    const reason = refusal(item, layout, guardStat);
    return reason ? [{ path: item.path, reason }] : [];
  });
}

const ledgerRefusals = (ledger) => (ledger?.listed ?? []).flatMap((item) => {
  const reason = ledger.guard(item.path);
  return reason ? [{ path: item.path, reason }] : [];
});

function settleScanned(file, ledgerRemoved, ledgerFailed, now) {
  const drop = [...ledgerRemoved.flatMap(({ entry, inner = [] }) => [entry, ...inner]), ...ledgerFailed.flatMap(({ inner }) => inner)];
  if (drop.length === 0 && ledgerFailed.length === 0) return {};
  const failed = ledgerFailed.map(({ entry, reason }) => ({ entry, reason }));
  const settled = settleLedger(file, { drop, failed, at: new Date(now).toISOString() });
  if (settled.reason) return { ledgerReason: settled.reason };
  return settled.refused.length > 0 ? { ledgerRefused: settled.refused } : {};
}

/** Removes `items` of the worktree folder and the `listed` paths of `ledger` (a scan of the ledger, or null to leave it); nothing at all when one is refused. */
export function applyPlan(items, layout, remove = rmSync, ledger = null, now = Date.now(), guardStat = undefined) {
  const refused = [...refusals(items, layout, guardStat), ...ledgerRefusals(ledger)];
  if (refused.length > 0) return { ok: false, refused, removed: [], failed: [], freedBytes: 0 };
  const removed = [];
  const failed = [];
  let freedBytes = 0;
  const ledgerRemoved = [];
  const ledgerFailed = [];
  const ledgerItems = ledger?.listed ?? [];
  for (const item of [...items.filter(({ kind }) => kind !== 'record'), ...ledgerItems]) {
    const fromLedger = ledgerItems.includes(item);
    try {
      remove(item.path, REMOVE_OPTIONS);
      removed.push(item.path);
      freedBytes += item.bytes;
      if (fromLedger) ledgerRemoved.push(item);
    } catch (error) {
      failed.push({ path: item.path, reason: error.message.slice(0, 300) });
      if (fromLedger) ledgerFailed.push({ entry: item.entry, inner: item.inner ?? [], reason: refusalReason(error) });
    }
  }
  const records = items.filter(({ kind }) => kind === 'record');
  if (records.length > 0) {
    const pruned = run('git', ['worktree', 'prune'], { cwd: layout.root });
    if (pruned.ok) removed.push(...records.map(({ path }) => path));
    else failed.push(...records.map(({ path }) => ({ path, reason: 'git worktree prune failed' })));
  }
  const settled = ledger ? settleScanned(ledger.file, ledgerRemoved, ledgerFailed, now) : {};
  return { ok: failed.length === 0, refused: [], removed, failed, freedBytes, ...settled };
}
