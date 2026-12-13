// The warning a session sends the owner once per window when it falls to the threshold or below.

import { readLimits } from '../../parallel/limits.mjs';
import { updateState } from '../../service/state.mjs';
import { text } from '../../service/texts.mjs';
import { windowLine } from './format.mjs';

export async function warnOfLowLimits({ stateDir, service, stateLock }) {
  const { known, lowWindows } = readLimits();
  if (!known) return;
  const toWarn = updateState(stateDir, (data) => {
    const warned = data.limitsWarned ?? {};
    data.limitsWarned = Object.fromEntries(lowWindows.map(({ window, resetsAt }) => [window, resetsAt]));
    return lowWindows.filter(({ window, resetsAt }) => warned[window] !== resetsAt);
  }, stateLock);
  for (const entry of toWarn) {
    await service.notify(text('limitsWarning', { line: windowLine(entry, Date.now()), threshold: entry.threshold }));
  }
}
