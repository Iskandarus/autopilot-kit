// A run journal in the fake repository, and a reader of the events the steps logged into it.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function openJournal(github) {
  const runs = join(github.commonDir, 'autopilot');
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, 'run-2026-10-18-1100.md'), 'Status: running\n# Autopilot run 2026-10-18 11:00\n\n## Tasks in flight\n\n## Handoff\n');
  const events = join(runs, 'run-2026-10-18-1100.events.jsonl');
  return () => (existsSync(events) ? readFileSync(events, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
}
