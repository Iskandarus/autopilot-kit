// The clean step: lists what removed worktrees and old builds left in the worktree folder, and removes it with --yes.

import { applyPlan } from './apply.mjs';
import { worktreesFolder } from '../worktrees/folder.mjs';
import { scan } from './worktree/scan.mjs';

const sizes = (items) => items.map(({ path, kind, bytes, reason }) => ({ path, ...(kind ? { kind } : {}), ...(reason ? { reason } : {}), ...(bytes === undefined ? {} : { bytes }) }));
const total = (items) => items.reduce((sum, { bytes }) => sum + bytes, 0);

export function cleanStep(context, args = []) {
  const flags = args.filter((arg) => arg !== '--yes');
  if (flags.length > 0) return { ok: false, reason: 'clean takes only --yes.' };
  const unusable = worktreesFolder(context.root).reason;
  if (unusable) return { ok: false, reason: unusable };
  const found = scan(context);
  const answer = { listed: sizes(found.listed), bytes: total(found.listed), kept: sizes(found.kept), pending: sizes(found.pending) };
  if (!args.includes('--yes')) return { ok: true, removedNothing: true, ...answer };
  const applied = applyPlan(found.listed, found.layout, context.remove);
  const { refused, ...done } = applied;
  return { ...(applied.ok ? { ok: true } : { ok: false, reason: refused.length > 0 ? `Nothing was removed: ${refused.map((item) => `${item.path}: ${item.reason}`).join('; ')}.` : 'Some paths were not removed.' }), ...answer, ...done, ...(refused.length > 0 ? { refused } : {}) };
}
