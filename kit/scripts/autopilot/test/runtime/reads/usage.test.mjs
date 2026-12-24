import { TEMP } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { main } from '../../../analyze/analyze.mjs';
import { config, useConfig } from '../../../config/active.mjs';
import { unnamedPaths } from '../../analyze/session-data/support.mjs';
import { SESSION_SCHEMA, fakeService } from '../../support/fake-service.mjs';
import { FAKE, addFake, removeFake } from '../support.mjs';

const SESSION = '11111111-aaaa-bbbb-cccc-000000000001';
const at = (minute) => `2026-10-20T09:${String(minute).padStart(2, '0')}:00.000Z`;

let service;
let previous = null;

afterEach(async () => {
  if (previous) useConfig(previous);
  previous = null;
  removeFake();
  await service.close();
});

function journalWithOneHandedOver() {
  const folder = mkdtempSync(join(TEMP, 'usage-unknown-'));
  const runs = join(folder, '.git', 'autopilot');
  mkdirSync(runs, { recursive: true });
  const journal = join(runs, 'run-2026-10-20-0900.md');
  writeFileSync(journal, 'Status: finished\n# Autopilot run\n\n## State\n\n### 5 Task\n- agent: a5 | ops | sonnet | 2026-10-20T09:00:00Z | 1\n');
  const events = [
    { ts: at(0), event: 'session_start', session: SESSION },
    { ts: at(5), event: 'begin', issue: 5, branch: 'a/5', worktree: 'w5' },
    { ts: at(20), event: 'ready', issue: 5, pr: 55, session: SESSION },
    { ts: at(30), event: 'handoff', reason: 'batch', handedOver: 1 },
  ];
  writeFileSync(journal.replace(/\.md$/, '.events.jsonl'), events.map((event) => `${JSON.stringify(event)}\n`).join(''));
  return journal;
}

test('TC-runtime-agents-usage-04 usage the runtime does not know is left out of the report and of the sent body, never shown as a figure', async () => {
  service = await fakeService();
  addFake();
  previous = useConfig({ ...config(), runtime: FAKE });

  const printed = await main([journalWithOneHandedOver(), '--send', '--session', SESSION], { service: service.client(), commonDir: undefined });

  assert.equal(printed.sent, true, printed.error);
  const md = readFileSync(printed.md, 'utf8');
  assert.match(md, /^Usage unknown: the runtime does not report it\.$/m);
  assert.doesNotMatch(md, /tokens|cost|share|\$|%|cache/i);
  assert.match(md, /^- Handed to the owner: 1$/m);
  const body = service.state.sessions.at(-1).body;
  assert.deepEqual(body.tasks, {});
  for (const key of ['tokens', 'cost', 'roles', 'models']) assert.equal(Object.hasOwn(body, key), false, key);
  for (const key of ['tokens', 'total_cost', 'lead_cost', 'lead_share', 'roles', 'models']) assert.equal(Object.hasOwn(body.run, key), false, `run.${key}`);
  assert.equal(body.handed, 1);
  assert.deepEqual(unnamedPaths(body, SESSION_SCHEMA), []);
});
