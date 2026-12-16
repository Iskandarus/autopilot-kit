// The run_stopped event of a relay stop that leaves no stop mark; a failure to write it is one warning and never changes the stop.

import { logEvent } from '../../run/events.mjs';

export function logUnmarkedStop(context, reason) {
  try {
    if (!logEvent(context.root, 'run_stopped', { reason })) console.warn('The run_stopped event was not written: no run journal is open.');
  } catch (error) {
    console.warn(`The run_stopped event was not written: ${error.message}.`);
  }
}
