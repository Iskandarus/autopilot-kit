// The events `next` carried out and has not reported for sure, kept in the state file under `carried` by key: `{kind, at, reports}` with what each put into the lists of the answer, and `reported: true` once an answer with it came to its end.

import { readState } from './file.mjs';

/** The key of a merge the owner made on GitHub, which has no event and so no id. */
export const mergeKey = (pr) => `pr ${pr}`;

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const entriesOf = ({ carried }) => Object.entries(isEntry(carried) ? carried : {}).filter(([, entry]) => isEntry(entry) && isEntry(entry.reports) && Object.values(entry.reports).every(Array.isArray));

/** Every entry as a map by key. */
export const readCarried = (stateDir, clock) => new Map(entriesOf(readState(stateDir, clock)));

/** Puts each entry of the map `changes` into the state `data`, and takes out the keys whose entry there is null. */
export function setCarried(data, changes) {
  const entries = [...new Map([...entriesOf(data), ...changes])].filter(([, entry]) => entry !== null);
  if (entries.length > 0) data.carried = Object.fromEntries(entries);
  else delete data.carried;
}
