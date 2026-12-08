// What the kit does itself about a lesson: a timeout raises the next limit of that check, up to the cap.

import { LIMIT_CAP, checkLimit } from '../history/limit.mjs';

const MINUTE_MS = 60 * 1000;
const RAISE = 1.5;

export const CEILING_ADVICE = 'raise timeoutMinutes of the check in autopilot.config.json by hand, or split the suite';

const minutes = (ms) => `${Math.round(ms / MINUTE_MS)} min`;

/** The outcome of a timeout at `limitMs` of a check configured at `configuredMs`: the floor of its next limit, or none at the ceiling. */
export function applyTimeout(limitMs, configuredMs) {
  const ceiling = configuredMs * LIMIT_CAP;
  if (limitMs >= ceiling) return { applied: null, floorMs: null, right: CEILING_ADVICE };
  const floorMs = Math.min(Math.ceil((limitMs * RAISE) / MINUTE_MS) * MINUTE_MS, ceiling);
  return { applied: `limit raised to ${minutes(floorMs)}`, floorMs, right: null };
}

/** The limit the next run of `check` gets, from its history and the floor its lessons set; either may be missing. */
export function limitOf(check, { history = null, lessons = null } = {}) {
  const floorMs = lessons?.floor(check) ?? 0;
  return history ? history.limit(check, check.timeoutMs, floorMs) : checkLimit(check.timeoutMs, [], floorMs);
}
