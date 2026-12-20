// Notes in the run journal a session that ended with the closing line but no handoff event, and names such sessions to the next one.

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { readableEvents } from './handed.mjs';

const MISSING_LINE = /^- relay: session (\S+) ended with the closing line but without log handoff; the next session rotates its notes first$/gm;

export const missingHandoffNote = (session) => `- relay: session ${session} ended with the closing line but without log handoff; the next session rotates its notes first`;

export function handedOff(events, session) {
  const start = events.findLastIndex((event) => event.event === 'session_start' && event.session === session);
  if (start === -1) return null;
  const next = events.findIndex((event, at) => at > start && event.event === 'session_start');
  const own = events.slice(start + 1, next === -1 ? undefined : next);
  const later = next === -1 ? [] : events.slice(next);
  const handoff = (event) => event.event === 'handoff';
  return own.some((event) => handoff(event) && event.rotatedLate !== true) || later.some((event) => handoff(event) && event.rotatedLate === true);
}

const journalText = (journal) => (existsSync(journal) ? readFileSync(journal, 'utf8') : '');

export function noteMissingHandoff(journal, session, closing) {
  if (!closing || !existsSync(journal)) return false;
  if (handedOff(readableEvents(journal), session) !== false) return false;
  if (journalText(journal).includes(missingHandoffNote(session))) return false;
  appendFileSync(journal, `\n${missingHandoffNote(session)}\n`);
  return true;
}

export function handoffMissing(journal, current = process.env.CLAUDE_CODE_SESSION_ID) {
  const events = readableEvents(journal);
  const named = [...journalText(journal).matchAll(MISSING_LINE)].map((match) => match[1]);
  return [...new Set(named)].filter((session) => session !== current && handedOff(events, session) === false);
}
