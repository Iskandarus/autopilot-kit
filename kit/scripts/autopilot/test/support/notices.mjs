// The Russian notices of the steps and the relay, built from the same templates the code reads.

import { text } from '../../service/texts.mjs';

export const RESUME_COMMAND = 'node scripts/autopilot/relay.mjs --resume';

export const stopped = (reason) => text('relayStopped', { reason });
export const stoppedUntil = (reason, at) => text('relayStoppedResume', { reason, at });
export const stoppedByHand = (reason) => text('relayStoppedByHand', { reason, command: RESUME_COMMAND });
export const stillWaits = (reason, at) => text('relayStillWaits', { reason, at });
export const heldAt = (reason, at) => text('relayHeldAt', { reason, at, command: RESUME_COMMAND });
export const RESUMING = text('relayResuming');
export const STOPPED_BY_OWNER = stopped('stop requested');

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const heldPattern = (reason) => new RegExp(`^${escapeRegex(heldAt(reason, 'AT')).replace('AT', '.+')}$`);

export const RESET_TEXT = /\d\d\.\d\d \d\d:\d\d \([^)]*\)/g;
export const RESET_MASK = '<reset>';

const windowLines = (windows, reset) => windows.map(([window, left, at = reset]) => text('limitWindowLine', { window, left, reset: at })).join('\n');

export const DEFAULT_THRESHOLDS = { '5h': 20, '7d': 20 };

const thresholdLines = (windows, thresholds) =>
  windows
    .filter(([window, left]) => left <= thresholds[window])
    .map(([window]) => text('limitThresholdLine', { window, threshold: thresholds[window] }))
    .join('\n');

export const heldByLimits = (windows, reset = RESET_MASK, thresholds = DEFAULT_THRESHOLDS) =>
  text('relayHeldByLimits', { windows: windowLines(windows, reset), thresholds: thresholdLines(windows, thresholds) });
export const limitsQuestion = (windows, reset = RESET_MASK, thresholds = DEFAULT_THRESHOLDS) =>
  text('limitsQuestion', { windows: windowLines(windows, reset), thresholds: thresholdLines(windows, thresholds) });
export const limitsWarning = (window, left, reset = RESET_MASK, thresholds = DEFAULT_THRESHOLDS) =>
  text('limitsWarning', { line: windowLines([[window, left]], reset), threshold: thresholds[window] });
export const maskResets = (value) => value.replace(RESET_TEXT, RESET_MASK);

const two = (value) => String(value).padStart(2, '0');

export const tashkentTime = (at) => {
  const date = new Date(Date.parse(at) + 5 * 60 * 60 * 1000);
  return `${two(date.getUTCDate())}.${two(date.getUTCMonth() + 1)} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
};

export const tashkentStamp = (at) => {
  const date = new Date(Date.parse(at) + 5 * 60 * 60 * 1000);
  return `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
};

export function resetAt(iso, nowIso) {
  const date = new Date(iso);
  const minutes = Math.round((date - new Date(nowIso)) / 60000);
  const left = minutes < 60 ? text('timeLeftMinutes', { minutes }) : text('timeLeftHours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  return `${two(date.getDate())}.${two(date.getMonth() + 1)} ${two(date.getHours())}:${two(date.getMinutes())} (${left})`;
}
