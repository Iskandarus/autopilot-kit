import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { readableEvents } from '../../../run/handoff/handed.mjs';
import { eventsPathOf } from '../../../run/journal.mjs';

let folder;

afterEach(() => {
  if (folder) rmSync(folder, { recursive: true, force: true });
  folder = null;
});

const lineOf = (event, issue) => JSON.stringify({ event, issue, ts: '2026-10-18T12:00:00Z' });

test('the events of a journal are read in their order', () => {
  folder = mkdtempSync(join(tmpdir(), 'handed-'));
  const journal = join(folder, 'run.md');
  writeFileSync(eventsPathOf(journal), `${lineOf('ready', 1)}\n${lineOf('ask', 2)}\n`);

  assert.deepEqual(readableEvents(journal).map(({ event, issue }) => [event, issue]), [['ready', 1], ['ask', 2]]);
});

test('an events file that exists but cannot be read gives no events', () => {
  folder = mkdtempSync(join(tmpdir(), 'handed-'));
  const journal = join(folder, 'run.md');
  mkdirSync(eventsPathOf(journal));

  assert.deepEqual(readableEvents(journal), []);
});
