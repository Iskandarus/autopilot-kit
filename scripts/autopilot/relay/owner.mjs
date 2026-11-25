// What the relay reads from the owner between sessions: a stop, low plan limits, and the events that wake it when nothing is left.

import { readLimits } from '../parallel/limits.mjs';
import { LONG_POLL_SECONDS } from '../service/api.mjs';
import { stopFile } from '../service/state.mjs';
import { limitHitReason } from './session/limits.mjs';

export const EMPTY_SESSIONS_TO_STOP = 3;
export const LIMIT_MARGIN_MS = 2 * 60 * 1000;
export const RETRY_MS = 30 * 1000;

export const STOP_REQUESTED = 'stop requested';
export const NOTHING_HANDED = 'three sessions in a row handed nothing to the owner';
export const LIMITS_UNKNOWN = 'plan limits unknown after the reset';

export function limitFigures({ now }) {
  const { known, left, resets, lowWindows, thresholds } = readLimits({ byResetTimes: true, now: now() });
  const figure = (label) => ({ label, percent: left[label], resetsAt: resets[label] * 1000, threshold: thresholds[label] });
  return { known, low: lowWindows.map(({ window }) => figure(window)), windows: Object.keys(left).map(figure) };
}

function resumeAtOf({ now }, resetTimes) {
  const known = resetTimes.filter(Number.isFinite);
  if (known.length === 0) return null;
  const at = Math.max(...known) + LIMIT_MARGIN_MS;
  return at > now() ? at : null;
}

export function lowReason(context, low, windows = low) {
  return {
    reason: `plan limits low: ${low.map(({ label, percent }) => `${label} ${percent}% left`).join(', ')}`,
    resumeAt: resumeAtOf(context, low.map(({ resetsAt }) => resetsAt)),
    limit: true,
    low,
    windows,
  };
}

async function pending(service) {
  try {
    return await service.pendingEvents();
  } catch {
    return [];
  }
}

export async function ownerStop({ service, stateDir }) {
  const stop = (await pending(service)).find((event) => event.kind === 'stop');
  if (stop) {
    await service.ack(stop.id).catch(() => null);
    return STOP_REQUESTED;
  }
  return stopFile(stateDir) ? STOP_REQUESTED : null;
}

export async function stopReason(context, emptyInARow, previous = null, { ignoreLow = false } = {}) {
  const owner = await ownerStop(context);
  if (owner) return { reason: owner, resumeAt: null, limit: false };
  const { low, windows } = limitFigures(context);
  if (previous?.limitHit) {
    const resetTimes = [Date.parse(previous.limitHit.resetsAt), ...low.map(({ resetsAt }) => resetsAt)];
    return { reason: limitHitReason(previous.limitHit), resumeAt: resumeAtOf(context, resetTimes), limit: true };
  }
  if (low.length > 0 && !ignoreLow) return lowReason(context, low, windows);
  return emptyInARow >= EMPTY_SESSIONS_TO_STOP ? { reason: NOTHING_HANDED, resumeAt: null, limit: false } : null;
}

export async function newestEventId(service) {
  return (await pending(service)).reduce((newest, event) => Math.max(newest, event.id), 0);
}

export async function waitForOwner(context, after) {
  while (!stopFile(context.stateDir) && !context.halted) {
    try {
      const events = await context.service.events({ after, wait: LONG_POLL_SECONDS, limit: 1 });
      if (events.length > 0) return;
    } catch {
      await context.sleep(RETRY_MS);
    }
  }
}
