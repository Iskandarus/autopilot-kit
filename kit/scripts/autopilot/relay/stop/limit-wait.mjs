// The wait of a relay that stopped on a plan limit: until the window resets, then a fresh look at the limits.

import { text } from '../../service/texts.mjs';
import { figureLines, localTime, thresholdLines } from '../../plan-limits/format.mjs';
import { clearMarker, leaveMarker, readMarker, RESUME_COMMAND } from './marker.mjs';
import { LIMITS_UNKNOWN, limitFigures, lowReason, ownerStop } from '../owner.mjs';

const iso = (at) => new Date(at).toISOString();

export function stopNotice({ reason, resumeAt, limit, low, windows }, now = Date.now()) {
  if (low) return text('relayHeldByLimits', { windows: figureLines(windows, now), thresholds: thresholdLines(low) });
  if (resumeAt) return text('relayStoppedResume', { reason, at: localTime(resumeAt) });
  if (limit) return text('relayStoppedByHand', { reason, command: RESUME_COMMAND });
  return text('relayStopped', { reason });
}

async function untilReset(context, resumeAt) {
  for (;;) {
    const owner = await ownerStop(context);
    if (owner) return owner;
    if (context.now() >= resumeAt) return null;
    await context.sleep(Math.min(context.limitPollMs, resumeAt - context.now()));
  }
}

async function tell(context, text) {
  await context.service.notify(text).catch(() => null);
}

export async function waitOutLimits(context, resumeAt) {
  let until = resumeAt;
  for (;;) {
    context.log({ event: 'limit_wait', resumeAt: iso(until) });
    const owner = await untilReset(context, until);
    if (owner) return { stop: { reason: owner, resumeAt: null, limit: false } };
    const { known, low } = limitFigures(context);
    if (low.length === 0 && !known) return { stop: { reason: LIMITS_UNKNOWN, resumeAt: null, limit: true } };
    if (low.length === 0) break;
    const next = lowReason(context, low);
    leaveMarker(context.stateDir, { ...readMarker(context.stateDir), reason: next.reason, resumeAt: next.resumeAt });
    await tell(context, text('relayStillWaits', { reason: next.reason, at: localTime(next.resumeAt) }));
    until = next.resumeAt;
  }
  clearMarker(context.stateDir);
  context.log({ event: 'limit_resumed' });
  await tell(context, text('relayResuming'));
  return { stop: null };
}
