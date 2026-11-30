// The wait step: polls the service for a new event of the owner until the window ends, a stop now is asked or the relay takes over.

import { LONG_POLL_SECONDS } from '../service/api.mjs';
import { relayTookOver } from '../service/lock.mjs';
import { openState, stopFile } from '../service/state.mjs';

const DEFAULT_WAIT_MINUTES = 8;
const STOP_CHECK_MS = 5000;

export async function waitStep(context, [minutes]) {
  const taken = relayTookOver(context);
  if (taken) return { ownerActed: false, ...taken };
  const until = Date.now() + Number(minutes ?? DEFAULT_WAIT_MINUTES) * 60 * 1000;
  const after = openState(context.stateDir).data.lastSeen;
  while (Date.now() < until && stopFile(context.stateDir) !== 'now') {
    const left = until - Date.now();
    const seconds = Math.max(1, Math.min(LONG_POLL_SECONDS, Math.ceil(left / 1000)));
    const slice = Math.min(left, context.stopCheckMs ?? STOP_CHECK_MS);
    const poll = new AbortController();
    const cut = setTimeout(() => { poll.abort(); }, slice);
    try {
      const events = await context.service.events({ after, wait: seconds, limit: 1, signal: poll.signal });
      if (events.length > 0) return { ownerActed: true };
    } catch {
      if (!poll.signal.aborted) await new Promise((resolve) => { setTimeout(resolve, slice); });
    } finally {
      clearTimeout(cut);
    }
  }
  return { ownerActed: false };
}
