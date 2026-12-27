// The plan limits of Claude Code, in the file its status line, or the host of a headless session, saves.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const WINDOWS = { five_hour: '5h', seven_day: '7d' };

const limitsFile = () => join(homedir(), '.claude', 'autopilot-limits.json');
const unknown = (reason) => ({ known: false, reason });

export function saveLimits(rateLimits) {
  writeFileSync(limitsFile(), JSON.stringify({ at: Date.now(), rateLimits }));
}

export function planLimits() {
  const file = limitsFile();
  if (!existsSync(file)) return unknown('No limits yet: the status line command is not set or has not run.');
  let saved;
  try {
    saved = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return unknown('The limits file is not readable.');
  }
  const { at, rateLimits } = saved;
  const windows = Object.entries(WINDOWS).flatMap(([key, label]) => {
    const window = rateLimits?.[key];
    return window ? [[label, { used: window.used_percentage, resetsAt: window.resets_at }]] : [];
  });
  return { known: true, at, windows: Object.fromEntries(windows) };
}
