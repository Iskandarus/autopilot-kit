// Ends the tree of a check whose supervisor was cut, from the pid file the supervisor wrote:
// on Windows found by id and creation time in one process list, elsewhere by its process group.

import { alive, endTree, firstLine, GONE_BOUND_MS, holdersOf, pollUntilGone, readCheckFile, realSleep } from '../end.mjs';
import { listWithin, ownRoot } from '../names.mjs';
import { endProcesses, snapshot } from './processes.mjs';

const unendedLine = (pid, reason) => `the tree of the check with pid ${pid} could not be ended: ${reason}\n`;

function runningLines(pid, left) {
  const others = left.filter((other) => other !== pid);
  const check = left.includes(pid) ? `the check with pid ${pid} was still running after its tree was ended\n` : '';
  const rest = others.length > 0 ? `${others.map((other) => `pid ${other}`).join(', ')}, of the tree of the check with pid ${pid}, still ran ${GONE_BOUND_MS / 1000} s after its end was asked\n` : '';
  return `${check}${rest}`;
}

/** Ends by id and creation time the check, when it still runs, and what was born under it, with their trees, from one process list; the lines for the log. */
function endByIdentity(check, { take, end, now, sleep, probe }) {
  if (check.launched === null || check.started === null) return unendedLine(check.pid, 'the time it started was not recorded');
  let list;
  try {
    list = listWithin(take, now);
  } catch (error) {
    return unendedLine(check.pid, `the processes could not be listed: ${firstLine(error)}`);
  }
  const top = ownRoot(list, check);
  const { ended } = end([...(top ? [top] : []), ...holdersOf(list, check)], { take: () => list });
  const pids = ended.map(({ pid }) => pid);
  if (pids.length === 0) return '';
  return runningLines(check.pid, pollUntilGone(() => pids.filter((pid) => probe(pid)), { now, sleep, sleepFirst: true }));
}

function endGroup(pid, { kill, now, sleep, probe }) {
  kill(pid);
  return runningLines(pid, pollUntilGone(() => (probe(pid) ? [pid] : []), { now, sleep, sleepFirst: true }));
}

/** Ends the tree of the check the pid file names when it is not marked ended and waits for what it ended to go; null when it names none, else `{ pid, note }` with the lines for the log. */
export function endOrphan(file, { platform = process.platform, kill = endTree, take = snapshot, end = endProcesses, now = Date.now, sleep = realSleep, probe = alive } = {}) {
  const check = readCheckFile(file);
  if (!check.pid || check.ended) return null;
  const waits = { now, sleep, probe };
  return { pid: check.pid, note: platform === 'win32' ? endByIdentity(check, { take, end, ...waits }) : endGroup(check.pid, { kill, ...waits }) };
}
