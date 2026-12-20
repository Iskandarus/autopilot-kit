// The Russian notices of the steps, built from the same templates the code reads.

import { text } from '../../service/texts.mjs';

export const RESET_TEXT = /\d\d\.\d\d \d\d:\d\d \([^)]*\)/g;
export const RESET_MASK = '<reset>';

const windowLines = (windows, reset) => windows.map(([window, left, at = reset]) => text('limitWindowLine', { window, left, reset: at })).join('\n');

export const DEFAULT_THRESHOLDS = { '5h': 20, '7d': 20 };

export const limitsWarning = (window, left, reset = RESET_MASK, thresholds = DEFAULT_THRESHOLDS) =>
  text('limitsWarning', { line: windowLines([[window, left]], reset), threshold: thresholds[window] });
export const maskResets = (value) => value.replace(RESET_TEXT, RESET_MASK);
