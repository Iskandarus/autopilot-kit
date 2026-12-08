// The time limit of a check: its configured limit, raised to follow the longest of its recent passing runs and the floor a lesson set.

const MINUTE_MS = 60 * 1000;
const RECENT_PASSES = 5;
const HEADROOM = 1.25;

export const LIMIT_CAP = 3;

export function checkLimit(configuredMs, entries = [], floorMs = 0) {
  const passes = entries.filter((entry) => entry.outcome === 'passed').slice(-RECENT_PASSES);
  const longest = passes.length === 0 ? 0 : Math.max(...passes.map((entry) => entry.ms));
  const followed = Math.ceil((longest * HEADROOM) / MINUTE_MS) * MINUTE_MS;
  return Math.min(Math.max(configuredMs, followed, floorMs), configuredMs * LIMIT_CAP);
}
