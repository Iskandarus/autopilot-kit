// The time limit of a check: its configured limit, raised to follow the longest of its recent passing runs.

const MINUTE_MS = 60 * 1000;
const RECENT_PASSES = 5;
const HEADROOM = 1.25;
const CAP = 3;

export function checkLimit(configuredMs, entries = []) {
  const passes = entries.filter((entry) => entry.outcome === 'passed').slice(-RECENT_PASSES);
  if (passes.length === 0) return configuredMs;
  const longest = Math.max(...passes.map((entry) => entry.ms));
  const followed = Math.ceil((longest * HEADROOM) / MINUTE_MS) * MINUTE_MS;
  return Math.min(Math.max(configuredMs, followed), configuredMs * CAP);
}
