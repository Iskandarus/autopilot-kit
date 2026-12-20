// Names the sessions that ended with the closing line but no handoff event, from the line a host wrote in the run journal.

import { existsSync, readFileSync } from 'node:fs';
import { OLD_HOLDER } from '../../host/old-names.mjs';
import { readableEvents } from './handed.mjs';

const MISSING_LINE = new RegExp(`^- (?:host|${OLD_HOLDER}): session (\\S+) ended with the closing line but without log handoff; the next session rotates its notes first$`, 'gm');

export const missingHandoffNote = (session) => `- host: session ${session} ended with the closing line but without log handoff; the next session rotates its notes first`;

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

export function handoffMissing(journal, current = process.env.CLAUDE_CODE_SESSION_ID) {
  const events = readableEvents(journal);
  const named = [...journalText(journal).matchAll(MISSING_LINE)].map((match) => match[1]);
  return [...new Set(named)].filter((session) => session !== current && handedOff(events, session) === false);
}
