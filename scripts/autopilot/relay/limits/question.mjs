// The question an explicit start asks on the terminal when a plan limit is low.

import { text } from '../../service/texts.mjs';
import { figureLines, thresholdLines } from '../../plan-limits/format.mjs';

export const START_NOW = 'start';
export const WAIT = 'wait';
export const EXIT = 'exit';

const CHOICES = { 1: START_NOW, 2: WAIT };

export async function askAboutLimits({ terminal, now }, { low, windows }) {
  const answer = await terminal.ask(text('limitsQuestion', { windows: figureLines(windows, now()), thresholds: thresholdLines(low) }));
  return CHOICES[String(answer).trim()] ?? EXIT;
}
