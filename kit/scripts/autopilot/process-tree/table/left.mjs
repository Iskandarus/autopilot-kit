// Ends what a check left running when it exited by itself while its tree was being ended at its limit.

import { alive, firstLine, GONE_BOUND_MS, holdersOf, pollUntilGone, realSleep } from '../end.mjs';
import { LIST_BOUND_MS, nameOnly } from '../names.mjs';
import { endProcesses, sameProcess, snapshot } from './processes.mjs';

const unendedLine = ({ pid, reason }) => `the tree of pid ${pid}, left by the check that exited at its limit, could not be ended: ${reason}\n`;

const runningLine = (left) => `${left.map(({ pid }) => `pid ${pid}`).join(', ')}, left by the check that exited at its limit, was still running ${GONE_BOUND_MS / 1000} s after its end was asked\n`;

function unreadList({ root, named, unlisted }, why) {
  const left = named.filter(({ pid }) => pid !== root.pid);
  if (left.length === 0) return { ended: [], unlisted: unlisted ?? why, note: '' };
  return { ended: [], note: left.map(({ pid }) => unendedLine({ pid, reason: `the processes could not be listed: ${why}` })).join('') };
}

/** Ends by pid and creation time the processes `named` before the exit of `root` and those born under it until `goneBy`, with their trees, and waits for them to go; answers `{ ended, unlisted?, note }`. With `reached` the named ones that are gone count as ended. */
export function endLeft({ root, goneBy, named, reached, unlisted }, { take = snapshot, end = endProcesses, now = Date.now, sleep = realSleep, probe = alive } = {}) {
  let list;
  try {
    list = take({ timeoutMs: LIST_BOUND_MS });
  } catch (error) {
    return unreadList({ root, named, unlisted }, firstLine(error));
  }
  const born = holdersOf(list, root).filter((p) => Date.parse(p.created) <= goneBy);
  const { ended } = end([...named, ...born], { take: () => list });
  const left = pollUntilGone(() => ended.filter(({ pid }) => probe(pid)), { now, sleep });
  const endedBefore = reached ? named.filter((p) => !list.some((q) => sameProcess(p, q))) : [];
  const gone = [...endedBefore, ...ended.filter((p) => !left.includes(p))].map(nameOnly);
  return { ended: gone, ...(unlisted && gone.length === 0 ? { unlisted } : {}), note: left.length > 0 ? runningLine(left) : '' };
}
