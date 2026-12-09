// Settles the listed ledger paths against each other and against the entries that stay: a path that is, holds or lies inside a path that stays is kept, and only the outermost listed path goes, taking the listed entries inside it along.

import { insideKey } from '../worktree/layout.mjs';
import { comparable, keysOf, keysOnDrive, realPathUnreadable, writtenKey } from './guard.mjs';

const HOLDS_STAYING = 'holds a path that stays';
const INSIDE_STAYING = 'inside a path that stays';

/** True when a path with the keys `outer` is or holds a path with the keys `inner`, written or real. */
const covers = (outer, inner) => outer.some((key) => inner.some((other) => key === other || insideKey(other, key)));

const stayingKeys = (path) => {
  try {
    return keysOf(path);
  } catch {
    return [writtenKey(path)];
  }
};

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

/** The listed rows with their keys, and the kept items of those whose real path cannot be read. */
function keyListed(rows) {
  const going = [];
  const unread = [];
  for (const row of rows) {
    try {
      going.push({ ...row, keys: keysOf(row.entry.path) });
    } catch (error) {
      unread.push({ row, kept: { path: row.listed.path, reason: realPathUnreadable(error) } });
    }
  }
  return { going, unread };
}

const outerOf = (going, item, at) => going.find((other, index) => index !== at && covers(other.keys, item.keys) && !(covers(item.keys, other.keys) && at < index));

/** `{listed, kept}` of the sorted ledger `rows` (`{entry, listed}` or `{entry}`): each listed item carries its scanned `entry` and `inner`, the scanned entries of the listed paths it holds. */
export function settleNesting(rows) {
  const withPath = rows.filter(({ entry }) => typeof entry?.path === 'string');
  const { going, unread } = keyListed(withPath.filter(({ listed }) => listed));
  const stayingRows = [...withPath.filter(({ listed }) => !listed), ...unread.map(({ row }) => row)];
  const unreadKept = unread.map(({ kept }) => kept);
  const written = stayingRows.find(({ entry }) => !comparable(entry.path));
  const staying = written ? [] : stayingRows.map((row) => ({ ...row, keys: stayingKeys(row.entry.path) }));
  const odd = written ?? staying.find(({ keys }) => !keysOnDrive(keys));
  if (odd) {
    const reason = `a path that stays cannot be compared: ${odd.entry.path}`;
    return { listed: [], kept: [...unreadKept, ...going.map(({ listed: { path } }) => ({ path, reason }))] };
  }
  const kept = [...unreadKept, ...keepNearStaying(going, staying)];
  const outer = going.filter((item, at) => !outerOf(going, item, at));
  const listed = outer.map((item) => ({ ...item.listed, entry: item.entry, inner: going.filter((other) => other !== item && covers(item.keys, other.keys)).map(({ entry }) => entry) }));
  return { listed, kept };
}
