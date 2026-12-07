// The sums of a read of the service's sessions, and the sessions whose counts or tasks the service does not hold.

const COUNTS = ['handed', 'merged', 'begun'];
const isCount = (value) => typeof value === 'number' && Number.isFinite(value);
const hasTasks = (session) => typeof session?.tasks === 'object' && session.tasks !== null;

export function totalsOf(sessions) {
  const sum = (key) => sessions.reduce((total, session) => total + (isCount(session?.[key]) ? session[key] : 0), 0);
  return { sessions: sessions.length, ...Object.fromEntries(COUNTS.map((key) => [key, sum(key)])) };
}

export const partialOf = (sessions) => sessions.filter((session) => !COUNTS.every((key) => isCount(session?.[key])) || !hasTasks(session)).map((session) => session?.session_id ?? null);
