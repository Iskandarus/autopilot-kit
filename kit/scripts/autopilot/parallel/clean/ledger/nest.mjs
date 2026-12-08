// Settles the listed ledger paths against each other and against the entries that stay: a path that is, holds or lies inside a path that stays is kept, and only the outermost listed path goes, taking the listed entries inside it along.

import { insideKey } from '../worktree/layout.mjs';
import { comparable, keysOf } from './guard.mjs';

export const HOLDS_STAYING = 'holds a path that stays';
export const INSIDE_STAYING = 'inside a path that stays';

/** True when a path with the keys `outer` is or holds a path with the keys `inner`, written or real. */
const covers = (outer, inner) => outer.some((key) => inner.some((other) => key === other || insideKey(other, key)));

function keepNearStaying(going, staying) {
  const kept = [];
  for (let moved = true; moved;) {
    moved = false;
    for (const item of [...going]) {
      const reason = staying.some(({ keys }) => covers(item.keys, keys)) ? HOLDS_STAYING : staying.some(({ keys }) => covers(keys, item.keys)) ? INSIDE_STAYING : null;
      if (!reason) continue;
      going.splice(going.indexOf(item), 1);
      staying.push(item);
      kept.push({ path: item.listed.path, reason });
      moved = true;
    }
  }
  return kept;
}

const outerOf = (going, item, at) => going.find((other, index) => index !== at && covers(other.keys, item.keys) && !(covers(item.keys, other.keys) && at < index));

/** `{listed, kept}` of the sorted ledger `rows` (`{entry, listed}` or `{entry}`): each listed item carries `inner`, the listed paths it holds. */
export function settleNesting(rows) {
  const withPath = rows.filter(({ entry }) => typeof entry?.path === 'string');
  const going = withPath.filter(({ listed }) => listed).map((row) => ({ ...row, keys: keysOf(row.entry.path) }));
  const stayingRows = withPath.filter(({ listed }) => !listed);
  const odd = stayingRows.find(({ entry }) => !comparable(entry.path));
  if (odd) {
    const reason = `a path that stays cannot be compared: ${odd.entry.path}`;
    return { listed: [], kept: going.map(({ listed: { path } }) => ({ path, reason })) };
  }
  const staying = stayingRows.map((row) => ({ ...row, keys: keysOf(row.entry.path) }));
  const kept = keepNearStaying(going, staying);
  const outer = going.filter((item, at) => !outerOf(going, item, at));
  const listed = outer.map((item) => ({ ...item.listed, inner: going.filter((other) => other !== item && covers(item.keys, other.keys)).map(({ listed: { path } }) => path) }));
  return { listed, kept };
}
