// The rise of the used percentage of a plan limit window over the run, from the limits events.

const WINDOWS = ['5h', '7d'];
const SAME_RESET_SECONDS = 60;
const MIN_SAMPLES = 2;

const absent = (value) => value === null || value === undefined;

export const weekOnly = (fiveHour, week) => absent(fiveHour) && !absent(week);

/** A run can span a change of plan, so a 5-hour figure counts only while the latest sample still carries one. */
export function reportsFiveHour({ limit5h, limitSamples = [] }) {
  if (absent(limit5h)) return false;
  const latest = limitSamples.at(-1);
  return latest === undefined || !absent(latest.used5h);
}

function riseOf(samples) {
  if (samples.length < MIN_SAMPLES) return null;
  let total = 0;
  for (let index = 1; index < samples.length; index += 1) {
    const { used, reset } = samples[index];
    const before = samples[index - 1];
    total += Math.abs(reset - before.reset) < SAME_RESET_SECONDS ? Math.max(used - before.used, 0) : used;
  }
  return Math.round(total * 100) / 100;
}

export function limitUse(events) {
  const limits = events.filter((event) => event.event === 'limits');
  return Object.fromEntries(WINDOWS.map((window) => {
    const samples = limits
      .filter((event) => typeof event.used?.[window] === 'number' && typeof event.resets?.[window] === 'number')
      .map((event) => ({ used: event.used[window], reset: event.resets[window] }));
    return [window, riseOf(samples)];
  }));
}

const usedOf = (event, window) => (typeof event.used?.[window] === 'number' ? event.used[window] : null);

export function limitSamples(events) {
  return events
    .filter((event) => event.event === 'limits' && typeof event.ts === 'string' && Number.isFinite(Date.parse(event.ts)))
    .map((event) => ({ at: event.ts, used5h: usedOf(event, '5h'), used7d: usedOf(event, '7d') }))
    .filter((sample) => sample.used5h !== null || sample.used7d !== null)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
