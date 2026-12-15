// Counts the tasks a relay session handed to the owner from the ready and ask events stamped with its session id.

import { belongsToTask, readEvents } from '../analyze/read/journal.mjs';
import { eventsPathOf } from '../run/journal.mjs';

const HANDING_EVENTS = ['ready', 'ask'];

export function readableEvents(journal) {
  try {
    return readEvents(eventsPathOf(journal)).events;
  } catch {
    return [];
  }
}

export function handedByEvents(journal, session) {
  const events = readableEvents(journal);
  const issues = events.filter((event) => HANDING_EVENTS.includes(event.event) && event.session === session && belongsToTask(event)).map((event) => event.issue);
  return new Set(issues).size;
}

export const handedOverBy = (journal, session, closing) => Math.max(handedByEvents(journal, session), closing?.handedOver ?? 0);
