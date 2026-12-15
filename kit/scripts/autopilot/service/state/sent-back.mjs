// The `merged` entry of a Send back whose first try opened the issue of a task merged on GitHub again, kept in the state file under `sentBackMerged` by event id, so a retry that finds the issue open answers it too; it goes once its event is acknowledged or a later event of its issue is.

import { updateState } from './file.mjs';

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const keptOf = (data) => (isEntry(data.sentBackMerged) ? data.sentBackMerged : {});

/** The `merged` entry the first try of the event kept in the state `data`, or null. */
export function keptSentBack(data, { id }) {
  const kept = keptOf(data)[String(id)];
  return isEntry(kept) && isEntry(kept.merged) ? kept.merged : null;
}

/** Keeps the `merged` entry of the event; throws when the state file cannot be written. */
export function keepSentBack(stateDir, { id, issue }, merged, clock) {
  updateState(stateDir, (data) => {
    data.sentBackMerged = { ...keptOf(data), [String(id)]: { issue, merged } };
  }, clock);
}

/** Drops from the state `data` the entries of events no longer `unacknowledged`, and those of an issue a later event of `pending` was acknowledged for. */
export function dropSentBack(data, pending, unacknowledged) {
  const waiting = new Set([...unacknowledged].map(String));
  const acknowledged = pending.filter(({ id }) => !waiting.has(String(id)));
  const isLive = ([key, entry]) => isEntry(entry) && waiting.has(key) && !acknowledged.some(({ id, issue }) => issue === entry.issue && Number(id) > Number(key));
  const kept = Object.entries(keptOf(data)).filter(isLive);
  if (kept.length > 0) data.sentBackMerged = Object.fromEntries(kept);
  else delete data.sentBackMerged;
}
