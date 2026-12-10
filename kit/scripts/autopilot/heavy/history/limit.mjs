// The time limit of a check: its configured limit, raised to follow the longest of its recent passing runs and the floor a lesson set; and the minutes a place for it claims.

const MINUTE_MS = 60 * 1000;
const RECENT_PASSES = 5;
const HEADROOM = 1.25;

export const LIMIT_CAP = 3;

const recentPasses = (entries) => entries.filter((entry) => entry.outcome === 'passed').slice(-RECENT_PASSES);

const followedMinutes = (passes) => Math.ceil((Math.max(...passes.map((entry) => entry.ms)) * HEADROOM) / MINUTE_MS);

export function checkLimit(configuredMs, entries = [], floorMs = 0) {
  const passes = recentPasses(entries);
  const followed = passes.length === 0 ? 0 : followedMinutes(passes) * MINUTE_MS;
  return Math.min(Math.max(configuredMs, followed, floorMs), configuredMs * LIMIT_CAP);
}

/** The whole minutes a place for a check claims: what its recent passes say it takes, at least 1 and never above `limitMs`; `limitMs` itself with no pass. */
export function checkClaim(limitMs, entries = []) {
  const passes = recentPasses(entries);
  const limitMinutes = limitMs / MINUTE_MS;
  return passes.length === 0 ? limitMinutes : Math.min(Math.max(1, followedMinutes(passes)), limitMinutes);
}
