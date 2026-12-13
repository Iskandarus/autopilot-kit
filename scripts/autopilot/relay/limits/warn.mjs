// The warning a session sends the owner once per window when it falls to the threshold or below.

import { readLimits } from '../../parallel/limits.mjs';
import { keep, updateState } from '../../service/state.mjs';
import { text } from '../../service/texts.mjs';
import { windowLine } from './format.mjs';

/** Warns the owner of the windows not warned of yet; a warning that could not be kept is not sent, and `stateNotKept` says so. */
export async function warnOfLowLimits({ stateDir, service, stateLock }) {
  const { known, lowWindows } = readLimits();
  if (!known) return {};
  let toWarn = [];
  const kept = keep(() => {
    toWarn = updateState(stateDir, (data) => {
      const warned = data.limitsWarned ?? {};
      data.limitsWarned = Object.fromEntries(lowWindows.map(({ window, resetsAt }) => [window, resetsAt]));
      return lowWindows.filter(({ window, resetsAt }) => warned[window] !== resetsAt);
    }, stateLock);
  });
  for (const entry of toWarn) {
    await service.notify(text('limitsWarning', { line: windowLine(entry, Date.now()), threshold: entry.threshold }));
  }
  return kept;
}
