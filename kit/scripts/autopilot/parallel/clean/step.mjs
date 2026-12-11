// The clean step: lists what removed worktrees and old builds left in the worktree folder and what earlier sessions left in the leftovers ledger, and removes it with --yes.

import { applyPlan } from './apply.mjs';
import { worktreesFolder } from '../worktrees/folder.mjs';
import { scanLedger } from './ledger/scan.mjs';
import { scan } from './worktree/scan.mjs';

const sizes = (items) => items.map(({ path, kind, bytes, reason }) => ({ path, ...(kind ? { kind } : {}), ...(reason ? { reason } : {}), ...(bytes === undefined ? {} : { bytes }) }));
const total = (items) => items.reduce((sum, { bytes }) => sum + bytes, 0);

function ledgerAnswer(ledger) {
  if (ledger.reason) return { ledgerReason: ledger.reason };
  if (ledger.listed.length === 0 && ledger.kept.length === 0) return {};
  return { ledger: { listed: sizes(ledger.listed), bytes: total(ledger.listed), kept: sizes(ledger.kept) } };
}

/** Runs clean with `args`; `removeLedger: false` lists the ledger's paths even under --yes and removes none of them. */
export function cleanStep(context, args = [], { removeLedger = true } = {}) {
  const flags = args.filter((arg) => arg !== '--yes');
  if (flags.length > 0) return { ok: false, reason: 'clean takes only --yes.' };
  const unusable = worktreesFolder(context.root).reason;
  if (unusable) return { ok: false, reason: unusable };
  const found = scan(context);
  const ledger = scanLedger(context, found.layout);
  const answer = { listed: sizes(found.listed), bytes: total(found.listed), kept: sizes(found.kept), pending: sizes(found.pending), ...ledgerAnswer(ledger) };
  if (!args.includes('--yes')) return { ok: true, removedNothing: true, ...answer };
  const applied = applyPlan(found.listed, found.layout, context.remove, removeLedger && !ledger.reason ? ledger : null, context.now ?? Date.now(), context.guardStat);
  const { refused, ledgerRefused, ...done } = applied;
  const settled = ledgerRefused ? { ledger: { ...answer.ledger, refused: ledgerRefused } } : {};
  return { ...(applied.ok ? { ok: true } : { ok: false, reason: refused.length > 0 ? `Nothing was removed: ${refused.map((item) => `${item.path}: ${item.reason}`).join('; ')}.` : 'Some paths were not removed.' }), ...answer, ...done, ...settled, ...(refused.length > 0 ? { refused } : {}) };
}
