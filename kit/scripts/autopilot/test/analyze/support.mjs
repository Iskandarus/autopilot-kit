// Copies a fixture run into a temporary folder and runs the analyzer on it.

import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../../analyze/analyze.mjs';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const PRICES = join(FIXTURES, 'prices.json');
export const ANALYZER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'analyze', 'analyze.mjs');

function withoutFiveHour(line) {
  const event = JSON.parse(line);
  delete event.used['5h'];
  delete event.resets['5h'];
  return JSON.stringify(event);
}

const WEEK_SAMPLE = '{"ts":"2026-10-16T15:31:00.000Z","event":"limits","used":{"7d":53},"resets":{"7d":1761120000}}';

export function copyRun(name, { withoutLimits = false, weekOnly = false, latestWeekOnly = false } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'autopilot-run-'));
  cpSync(join(FIXTURES, name), folder, { recursive: true });
  const journal = join(folder, 'run-2026-10-16-1405.md');
  if (withoutLimits) {
    const events = join(folder, 'run-2026-10-16-1405.events.jsonl');
    const kept = readFileSync(events, 'utf8').split('\n').filter((line) => !line.includes('"limits"'));
    writeFileSync(events, kept.join('\n'));
  }
  if (weekOnly) {
    const events = join(folder, 'run-2026-10-16-1405.events.jsonl');
    const lines = readFileSync(events, 'utf8').split('\n');
    writeFileSync(events, lines.map((line) => (line.includes('"limits"') ? withoutFiveHour(line) : line)).join('\n'));
  }
  if (latestWeekOnly) {
    const events = join(folder, 'run-2026-10-16-1405.events.jsonl');
    writeFileSync(events, `${readFileSync(events, 'utf8').trimEnd()}\n${WEEK_SAMPLE}\n`);
  }
  return { journal, projects: join(folder, 'project') };
}

export function analyzeRun(name, options) {
  const run = copyRun(name, options);
  const result = analyze(run.journal, { prices: PRICES, projects: run.projects });
  return { ...result, html: readFileSync(result.files.html, 'utf8'), md: readFileSync(result.files.md, 'utf8') };
}
