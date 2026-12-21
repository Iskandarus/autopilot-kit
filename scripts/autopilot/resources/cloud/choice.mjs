// Where a run that may go to the cloud or stay on this computer goes: the word of the model, a refusal of the cloud that still stands, the record of its times and the two queues of the machine, the look at them and the join being one change.

import { providerOf } from '../../checks/remote/providers.mjs';
import { wholeSection } from '../../checks/remote/account/entry.mjs';
import { isWhole } from '../kinds.mjs';
import { admissible, expectedWait, holding } from '../rules.mjs';
import { cloudRequest } from './place.mjs';

const MINUTE_MS = 60 * 1000;
const REFUSAL_MS = 10 * MINUTE_MS;

/** Minutes with one decimal at most. */
export const minutesOf = (ms) => Math.round((ms / MINUTE_MS) * 10) / 10;

/** The cloud the section `remote` sends the runs of `project` to as `{ size, hideNames }`, `size` being its machine, the vCPU of a run and the capacity when one is set; null when its entry cannot be read. */
export function cloudOf(remote, project) {
  const { remote: whole, hideNames, account } = wholeSection(remote);
  return whole ? { size: providerOf(whole).place(whole, { project, account }), hideNames } : null;
}

/** The last refusal of the cloud `machine` for want of room among the finished `lines`, as its text, while it stands at `now`: 10 minutes, or until a later run there had a container; else null. */
export function standingRefusal(lines, machine, now) {
  const there = lines.filter((line) => line.machine === machine);
  const at = there.findLastIndex((line) => line.noRoom);
  if (at < 0 || there.slice(at + 1).some((line) => Number.isFinite(line.containerMs))) return null;
  return now <= Date.parse(there[at].at) + REFUSAL_MS ? there[at].noRoom : null;
}

/** Why no run goes to `machine` while its refusal `text` stands. */
export const noRoomText = (machine, text) => `${machine} had no room for a run less than 10 min ago: ${text}`;

/** Whether a place asked for with `request` would be let in at once among `entries`, and in how many ms it is expected when not. */
function standingOf(entries, now, request) {
  const probe = { ...request, state: 'waiting' };
  const free = admissible([...entries, probe]).includes(probe);
  return { free, waitMs: free ? 0 : expectedWait(entries, now, request) };
}

/** How the queue of the cloud of `size` stands for one more run of it, with the vCPU its holders take, the strictest capacity among them and it, and whether a session holds the whole of it or waits for it. */
function cloudStanding(entries, now, size) {
  const request = cloudRequest(size, {});
  const there = entries.filter((entry) => entry.resource === request.resource);
  const held = there.filter(holding);
  return {
    ...standingOf(entries, now, request),
    used: held.reduce((sum, { vcpu = 0 }) => sum + vcpu, 0),
    capacity: Math.min(...[size, ...held].map(({ capacity }) => capacity ?? Infinity)),
    whole: there.some(isWhole),
  };
}

const HERE_REQUEST = { resource: 'cpu', exclusive: true };

/** In how many minutes `queue` lets in one more heavy run here and, with a `remote` section, one of `project` in its cloud, as `{ here, cloud? }`, `cloud` null when its entry cannot be read; null when the queue cannot be. */
export function waitsNow(queue, remote, project) {
  try {
    const entries = queue.evaluate();
    const now = queue.now();
    const here = minutesOf(standingOf(entries, now, HERE_REQUEST).waitMs);
    if (!remote) return { here };
    const cloud = cloudOf(remote, project);
    return { here, cloud: cloud && minutesOf(cloudStanding(entries, now, cloud.size).waitMs) };
  } catch {
    return null;
  }
}

/** The sooner start by the two queues as `{ to, reason }`, the cloud at a tie. */
function soonerStart({ machine, cloud, here }) {
  const room = `(${cloud.used} of ${cloud.capacity} vCPU)`;
  if (cloud.free) return { to: 'cloud', reason: `${machine} has a free place ${room} and this computer is ${here.free ? 'free too' : 'busy'}` };
  if (here.free) return { to: 'here', reason: `${machine} is ${cloud.whole ? 'held or waited for whole by one session' : `full ${room}`} and this computer is free` };
  return { to: here.waitMs < cloud.waitMs ? 'here' : 'cloud', reason: `both are busy: a place is expected in ${minutesOf(cloud.waitMs)} min in ${machine} and in ${minutesOf(here.waitMs)} min on this computer` };
}

/** The sooner end by the two queues and the median times as `{ to, reason }`, the cloud at a tie. */
function soonerEnd({ machine, cloud, here, times }) {
  const cloudEnd = cloud.waitMs + times.cloudMs;
  const hereEnd = here.waitMs + times.hereMs;
  return { to: hereEnd < cloudEnd ? 'here' : 'cloud', reason: `an end is expected in ${minutesOf(cloudEnd)} min in ${machine} and in ${minutesOf(hereEnd)} min on this computer` };
}

/** Where a run goes as `{ to, reason, told }`, `told` saying whether there was a choice to tell of: by the two standings and the median `times`, after the cloud for a run that takes `limitMs` or more here. */
function byRecordAndQueues({ machine, size, times, limitMs, cloud, here }) {
  const timed = times.hereMs !== null && times.cloudMs !== null;
  const told = timed || size.capacity !== undefined || cloud.whole;
  if (limitMs && times.hereMs !== null && times.hereMs >= limitMs) return { to: 'cloud', reason: `it took ${minutesOf(limitMs)} min or more on this computer`, told };
  return { ...(timed ? soonerEnd : soonerStart)({ machine, cloud, here, times }), told };
}

/** Where a run goes as `{ to, reason, told }` in the order of the rules: the word of the model, a refusal that stands, then the record and the queues as `entries` hold them at `now`. */
function choiceFor({ size, word, refusal, times, limitMs }, { entries, now, request, parentHolds, only }) {
  if (word) return { to: word.to, reason: word.why, told: true };
  if (refusal) return { to: 'here', reason: noRoomText(size.machine, refusal), told: true };
  if (only) return { to: 'cloud', told: false };
  const here = parentHolds ? { free: true, waitMs: 0 } : standingOf(entries, now, request);
  return byRecordAndQueues({ machine: size.machine, size, times, limitMs, cloud: cloudStanding(entries, now, size), here });
}

/**
 * Chooses for one run and joins the queue of its choice in `queue`, the look and the join being one change; answers `{ to, reason, told, later?, place }`, `to` being `cloud` or `here` and `place` the one joined, null for a run in the place of a parent.
 * `what` holds the `size` of the cloud, the `word` `{ to, why }` of the model, the `refusal` that stands, the median `times` `{ hereMs, cloudMs }` and the `limitMs` of a run here, each null when there is none; `requests` is what is asked for in each queue as `{ cloud, here }`.
 * `parentIn(entries)` names the place a parent holds, which counts as a free computer, or when the gate does not `joinsParent` as one the queues never choose. A run that is to go here while `hereTaken` joins nothing and answers `later`.
 */
export function joinSooner(queue, what, { requests, parentIn, joinsParent, hereTaken = false }) {
  let choice = null;
  const place = queue.enqueueChosen((entries, now) => {
    const parentHolds = parentIn(entries) !== null;
    choice = choiceFor(what, { entries, now, request: requests.here, parentHolds, only: parentHolds && !joinsParent });
    if (choice.to === 'cloud') return requests.cloud;
    if (hereTaken) choice.later = true;
    return hereTaken || parentHolds ? null : requests.here;
  });
  return { ...choice, place };
}
