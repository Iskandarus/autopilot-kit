// The plan-limit figures worded for the owner: a window, what is left of it and when it resets.

import { text } from '../../service/texts.mjs';

const two = (value) => String(value).padStart(2, '0');

export function localTime(at) {
  const date = new Date(at);
  return `${two(date.getDate())}.${two(date.getMonth() + 1)} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function timeLeft(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return text('timeLeftMinutes', { minutes });
  return text('timeLeftHours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

export function resetText(resetsAtMs, now) {
  return `${localTime(resetsAtMs)} (${timeLeft(resetsAtMs - now)})`;
}

export function windowLine({ window, left, resetsAt }, now) {
  return text('limitWindowLine', { window, left, reset: resetText(resetsAt * 1000, now) });
}

export function windowLines(windows, now) {
  return windows.map((entry) => windowLine(entry, now)).join('\n');
}

export function resetTexts(resets, now) {
  return Object.fromEntries(Object.entries(resets).map(([window, at]) => [window, resetText(at * 1000, now)]));
}

export function thresholdLines(figures) {
  return figures.map(({ label, threshold }) => text('limitThresholdLine', { window: label, threshold })).join('\n');
}

export function figureLines(figures, now) {
  return windowLines(figures.map(({ label, percent, resetsAt }) => ({ window: label, left: percent, resetsAt: resetsAt / 1000 })), now);
}
