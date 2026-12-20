// The wait step: polls the service for a new event of the owner until the window ends, a stop now is asked or the host of a run takes over.

import { LONG_POLL_SECONDS } from '../service/api.mjs';
import { realClock } from '../service/clock.mjs';
import { hostTookOver } from '../service/lock.mjs';
import { openState, stopFile, tryRead } from '../service/state.mjs';

const DEFAULT_WAIT_MINUTES = 8;
const STOP_CHECK_MS = 5000;

async function pollOnce({ service }, { now, sleep }, { after, until, sliceMs }) {
  const left = until - now();
  const seconds = Math.max(1, Math.min(LONG_POLL_SECONDS, Math.ceil(left / 1000)));
  const slice = Math.min(left, sliceMs);
  const poll = new AbortController();
  const cutTimer = new AbortController();
  sleep(slice, cutTimer.signal).then(() => poll.abort(), () => {});
  let failed = false;
  try {
    const events = await service.events({ after, wait: seconds, limit: 1, signal: poll.signal });
    if (events.length > 0) return true;
  } catch {
    failed = !poll.signal.aborted;
  } finally {
    cutTimer.abort();
  }
  if (failed) await sleep(slice);
  return false;
}

export async function waitStep(context, [minutes]) {
  const taken = hostTookOver(context);
  if (taken) return { ownerActed: false, ...taken };
  const { value: after, unread } = tryRead(() => openState(context.stateDir, context.stateLock).data.lastSeen);
  if (unread) return { ok: false, ownerActed: false, reason: `Not waited: ${unread}. Call wait again.` };
  const clock = context.clock ?? realClock;
  const until = clock.now() + Number(minutes ?? DEFAULT_WAIT_MINUTES) * 60 * 1000;
  const sliceMs = context.stopCheckMs ?? STOP_CHECK_MS;
  while (clock.now() < until && stopFile(context.stateDir) !== 'now') {
    if (await pollOnce(context, clock, { after, until, sliceMs })) return { ownerActed: true };
  }
  return { ownerActed: false };
}
