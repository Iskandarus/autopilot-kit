// The limit use over time: the weekly and the 5-hour series from the run's samples, or one weekly point per session.

const MINUTE_MS = 60000;

const point = (at, value) => ({ at, value });

function sessionEnd(row) {
  const start = Date.parse(row.startedAt);
  return new Date(start + (row.durationMin ?? 0) * MINUTE_MS).toISOString();
}

export function limitSeries(metrics) {
  const samples = [...(metrics.limitSamples ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (samples.length > 0) {
    const of = (key) => samples.filter((sample) => Number.isFinite(sample[key])).map((sample) => point(sample.at, sample[key]));
    return { source: 'samples', weekly: of('used7d'), fiveHour: of('used5h') };
  }
  const sessions = (metrics.sessions ?? []).filter((row) => row.startedAt && Number.isFinite(row.used7d));
  const weekly = sessions.map((row) => point(sessionEnd(row), row.used7d)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { source: 'sessions', weekly, fiveHour: [] };
}
