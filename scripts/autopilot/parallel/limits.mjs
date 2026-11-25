#!/usr/bin/env node
// The plan limits the session reports to its status line, or the relay reads from a headless session's stream: written there, read by the autopilot before it starts a task.
// As the status line command: node <repository>/scripts/autopilot/parallel/limits.mjs

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FILE = join(homedir(), '.claude', 'autopilot-limits.json');
const THRESHOLDS_FILE = join(homedir(), '.claude', 'autopilot-thresholds.json');
export const DEFAULT_THRESHOLD = 20;
export const MIN_THRESHOLD = 1;
export const MAX_THRESHOLD = 90;
const STALE_MINUTES = 30;
const WINDOWS = { five_hour: '5h', seven_day: '7d' };

function resetsIn(epochSeconds) {
  const minutes = Math.max(0, Math.round((epochSeconds * 1000 - Date.now()) / 60000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}` : `${minutes}m`;
}

const validThreshold = (value) => Number.isInteger(value) && value >= MIN_THRESHOLD && value <= MAX_THRESHOLD;
const RANGE_MESSAGE = `Use a whole percent from ${MIN_THRESHOLD} to ${MAX_THRESHOLD}, or reset.`;
const LABELS = Object.values(WINDOWS);

function readThresholdsFile() {
  try {
    const saved = JSON.parse(readFileSync(THRESHOLDS_FILE, 'utf8'));
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

export function thresholds() {
  const saved = readThresholdsFile();
  const shared = validThreshold(saved.threshold) ? saved.threshold : DEFAULT_THRESHOLD;
  return Object.fromEntries(LABELS.map((label) => [label, validThreshold(saved[label]) ? saved[label] : shared]));
}

const asPercent = (percent) => (typeof percent === 'string' && /^[0-9]{1,3}$/.test(percent) ? Number(percent) : percent);

export function setThreshold(percent, window = null) {
  const value = asPercent(percent);
  if (!validThreshold(value)) throw new Error(RANGE_MESSAGE);
  if (window && !LABELS.includes(window)) throw new Error(`Name a window: ${LABELS.join(' or ')}.`);
  const set = Object.fromEntries((window ? [window] : LABELS).map((label) => [label, value]));
  writeFileSync(THRESHOLDS_FILE, JSON.stringify({ ...thresholds(), ...set }));
  return thresholds();
}

export function resetThreshold(window = null) {
  return setThreshold(DEFAULT_THRESHOLD, window);
}

export function applyThresholdArgs(args) {
  const window = LABELS.includes(args[0]) ? args[0] : null;
  const values = window ? args.slice(1) : args;
  if (values.length !== 1) throw new Error(window ? `Give a percent or reset after ${window}. ${RANGE_MESSAGE}` : RANGE_MESSAGE);
  return values[0] === 'reset' ? resetThreshold(window) : setThreshold(values[0], window);
}

export function saveLimits(rateLimits) {
  writeFileSync(FILE, JSON.stringify({ at: Date.now(), rateLimits }));
}

const unknownLimits = (reason) => ({ known: false, left: {}, resets: {}, low: [], lowWindows: [], thresholds: thresholds(), reason });

export function readLimits({ byResetTimes = false, now = Date.now() } = {}) {
  if (!existsSync(FILE)) return unknownLimits('No limits yet: the status line command is not set or has not run.');
  let saved;
  try {
    saved = JSON.parse(readFileSync(FILE, 'utf8'));
  } catch {
    return unknownLimits('The limits file is not readable.');
  }
  if (!byResetTimes && now - saved.at > STALE_MINUTES * 60 * 1000) return unknownLimits(`The limits are older than ${STALE_MINUTES} minutes.`);
  const low = [];
  const lowWindows = [];
  const left = {};
  const resets = {};
  const limits = thresholds();
  for (const [key, label] of Object.entries(WINDOWS)) {
    const window = saved.rateLimits?.[key];
    if (window?.used_percentage === undefined) continue;
    const passed = window.resets_at * 1000 < now;
    if (passed && !byResetTimes) continue;
    left[label] = passed ? 100 : Math.round(100 - window.used_percentage);
    resets[label] = window.resets_at;
    if (left[label] <= limits[label]) {
      low.push(`${label} limit ${left[label]}% left (threshold ${limits[label]}%), resets in ${resetsIn(window.resets_at)}`);
      lowWindows.push({ window: label, left: left[label], resetsAt: window.resets_at, threshold: limits[label] });
    }
  }
  return { known: Object.keys(left).length > 0, left, resets, low, lowWindows, thresholds: limits };
}

function statusLine(input) {
  const data = JSON.parse(input || '{}');
  if (data.rate_limits) saveLimits(data.rate_limits);
  const parts = Object.entries(WINDOWS)
    .filter(([key]) => data.rate_limits?.[key])
    .map(([key, label]) => `${label} ${Math.round(100 - data.rate_limits[key].used_percentage)}% left`);
  console.log([data.model?.display_name, ...parts].filter(Boolean).join(' | '));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let input = '';
  process.stdin.on('data', (chunk) => { input += chunk; });
  process.stdin.on('end', () => statusLine(input));
}
