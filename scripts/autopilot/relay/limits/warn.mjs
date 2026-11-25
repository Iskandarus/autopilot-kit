// The warning a session sends the owner once per window when it falls to the threshold or below.

import { readLimits } from '../../parallel/limits.mjs';
import { openState } from '../../service/state.mjs';
import { text } from '../../service/texts.mjs';
import { windowLine } from './format.mjs';

export async function warnOfLowLimits({ stateDir, service }) {
  const { known, lowWindows } = readLimits();
  if (!known) return;
  const state = openState(stateDir);
  const warned = state.data.limitsWarned ?? {};
  const now = Object.fromEntries(lowWindows.map(({ window, resetsAt }) => [window, resetsAt]));
  state.data.limitsWarned = now;
  state.save();
  for (const entry of lowWindows.filter(({ window, resetsAt }) => warned[window] !== resetsAt)) {
    await service.notify(text('limitsWarning', { line: windowLine(entry, Date.now()), threshold: entry.threshold }));
  }
}
