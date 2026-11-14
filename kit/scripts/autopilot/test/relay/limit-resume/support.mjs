// Fake time, plan-limit figures and marks for the limit-resume cases of the relay.

import { HOME } from '../../support/sandbox.mjs';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MARKER_FILE } from '../../../relay/stop/marker.mjs';
import { heldByLimits, resetAt } from '../../support/notices.mjs';
import { until } from '../support.mjs';

export const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');
export const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');
export const FIVE_HOUR_RESET = '2026-10-18T15:00:00.000Z';
export const WEEKLY_RESET = '2026-10-20T00:00:00.000Z';

export const seconds = (iso) => Date.parse(iso) / 1000;
export const afterMargin = (iso) => Date.parse(iso) + 2 * 60 * 1000;

export function limitFiles() {
  writeFileSync(THRESHOLDS, JSON.stringify({ '5h': 20, '7d': 20 }));
}

export function cleanLimitFiles() {
  rmSync(LIMITS, { force: true });
  rmSync(THRESHOLDS, { force: true });
}

export function writeLimits(windows) {
  const rateLimits = Object.fromEntries(Object.entries(windows).map(([key, [used, resetsAt]]) => [key, { used_percentage: used, resets_at: seconds(resetsAt) }]));
  writeFileSync(LIMITS, JSON.stringify({ at: Date.now(), rateLimits }));
}

export const reported = (windows, status = 'allowed_warning', extra = {}) => ({
  status,
  ...extra,
  unifiedWindows: Object.fromEntries(Object.entries(windows).map(([key, [utilization, resetsAt]]) => [key, { utilization, resetsAt: seconds(resetsAt) }])),
});

export function steppedClock(start, onSleep = () => {}) {
  let at = Date.parse(start);
  const sleeps = [];
  return {
    sleeps,
    now: () => at,
    sleep: async (ms) => {
      at += ms;
      sleeps.push(at);
      await onSleep(at, sleeps.length);
    },
  };
}

export function once(trigger, act) {
  let fired = false;
  return (at) => {
    if (fired || at < trigger) return;
    fired = true;
    act(at);
  };
}

export const readMark = (stateDir) => {
  const file = join(stateDir, MARKER_FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
};

export function writeMark(stateDir, mark) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, MARKER_FILE), JSON.stringify({ reason: 'plan limits low: 5h 15% left', at: '2026-10-18T12:00:00.000Z', told: false, cut: null, ...mark }));
}

export async function stopWhileWaiting(harness, polls = 1) {
  await until(() => harness.counter.polls === polls, `long poll ${polls}`);
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
}

export const texts = (harness) => harness.service.state.notices.map(({ text }) => text);

export { RESUMING, STOPPED_BY_OWNER } from '../../support/notices.mjs';
export { stoppedUntil as waits } from '../../support/notices.mjs';

export const START = '2026-10-18T12:00:00.000Z';
export const heldNotice = (label, left, resetIso, nowIso = START) => heldByLimits([[label, left, resetAt(resetIso, nowIso)]]);
