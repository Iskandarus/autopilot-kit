// The events of one session: from its session_start up to the start of the next session.

const timeOf = (event) => Date.parse(event.ts);

export function spanOf(events, session) {
  const starts = events
    .filter((event) => event.event === 'session_start' && typeof event.session === 'string' && !Number.isNaN(timeOf(event)))
    .sort((a, b) => timeOf(a) - timeOf(b));
  const own = starts.find((event) => event.session === session);
  if (own === undefined) return undefined;
  const next = starts.find((event) => timeOf(event) > timeOf(own) && event.session !== session);
  return events.filter((event) => !Number.isNaN(timeOf(event)) && timeOf(event) >= timeOf(own) && (next === undefined || timeOf(event) < timeOf(next)));
}
