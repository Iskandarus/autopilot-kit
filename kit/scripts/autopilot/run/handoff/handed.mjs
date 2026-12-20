// The events of a run journal, none when they cannot be read.

import { readEvents } from '../../analyze/read/journal.mjs';
import { eventsPathOf } from '../journal.mjs';

export function readableEvents(journal) {
  try {
    return readEvents(eventsPathOf(journal)).events;
  } catch {
    return [];
  }
}
