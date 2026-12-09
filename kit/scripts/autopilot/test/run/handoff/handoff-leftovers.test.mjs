process.env.CLAUDE_CODE_SESSION_ID = 'sess-A';
import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { beforeEach, test } from 'node:test';
import { logStep } from '../../../run/events.mjs';
import { emptyTemplate } from '../../../run/sections.mjs';

let counter = 0;
let journal;
let ledger;
const writeJournal = (note) => writeFileSync(journal, emptyTemplate('2026-10-16').replace('## This session\n', `## This session\n\n- ${note}\n`));

const entryOf = (path, session, state = 'in use') => ({ path: resolve(path), kind: 'folder', holder: 'h', agent: 'a', project: 'p', why: '', keep: null, since: new Date().toISOString(), state, session });
const folder = (name) => {
  const path = join(TEMP, `${name}-${counter}`);
  mkdirSync(path, { recursive: true });
  return path;
};
const previous = () => readFileSync(journal, 'utf8').split(/^## /m).find((part) => part.startsWith('Previous session')).trim().split('\n');

let root;

beforeEach(() => {
  counter += 1;
  root = join(TEMP, `repo-${counter}`);
  mkdirSync(root, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: root });
  const dir = join(root, '.git', 'autopilot');
  mkdirSync(dir, { recursive: true });
  journal = join(dir, 'run-2026-10-16-1405.md');
  writeJournal('did a thing');
  mkdirSync(process.env.AUTOPILOT_RESOURCES_DIR, { recursive: true });
  ledger = join(process.env.AUTOPILOT_RESOURCES_DIR, 'leftovers.json');
});

const run = () => logStep({ root, stateDir: null, relay: true }, ['handoff', '{"reason":"small"}']);

test('TC-leftovers-handoff-01 the handoff writes the leftovers of the current session and drops the gone ones from the ledger', () => {
  const qa = folder('qa');
  const old = folder('old');
  const gone = join(TEMP, `gone-${counter}`);
  const other = folder('other');
  const entries = [entryOf(qa, 'sess-A'), entryOf(old, 'sess-A', 'refused'), entryOf(gone, 'sess-A'), entryOf(other, 'sess-B')];
  writeFileSync(ledger, JSON.stringify(entries));

  assert.deepEqual(run(), { ok: true, ledger: { ok: true, marked: 2 } });

  assert.equal(previous().at(-1), `- leftovers: 2 in the ledger (0 in use, 1 left, 1 refused: ${resolve(old)} (no reason recorded))`);
  assert.deepEqual(JSON.parse(readFileSync(ledger, 'utf8')).map((entry) => entry.path), [resolve(qa), resolve(old), resolve(other)]);
});

test('TC-leftovers-handoff-02 none for the session, and an unreadable ledger never stops the handoff', () => {
  writeFileSync(ledger, JSON.stringify([entryOf(folder('other'), 'sess-B')]));
  assert.deepEqual(run(), { ok: true, ledger: { ok: true, marked: 0 } });
  assert.equal(previous().at(-1), '- leftovers: none in the ledger');

  writeJournal('did more');
  writeFileSync(ledger, 'not json');
  const answer = run();
  assert.deepEqual(answer, { ok: true, ledger: { ok: false, reason: answer.ledger.reason } });
  assert.match(answer.ledger.reason, /is not JSON/);
  assert.ok(answer.ledger.reason.includes(ledger));
  const last = previous().at(-1);
  assert.match(last, /^- leftovers: the ledger is not readable: .*is not JSON/);
  assert.equal(readFileSync(ledger, 'utf8'), 'not json');
});

test('TC-leftovers-states-04 the handoff counts the session entries by state and names each refused path with its reason', () => {
  const [inUse, left, refused, other] = ['use', 'left', 'refused', 'other'].map(folder);
  const reason = { reason: 'access denied', at: '2026-12-08T10:05:00.000Z', by: 'sess-A' };
  writeFileSync(ledger, JSON.stringify([entryOf(inUse, 'sess-A'), entryOf(left, 'sess-A', 'left'), { ...entryOf(refused, 'sess-A', 'refused'), refusal: reason }, entryOf(other, 'sess-B')]));

  assert.deepEqual(run(), { ok: true, ledger: { ok: true, marked: 1 } });

  assert.equal(previous().at(-1), `- leftovers: 3 in the ledger (0 in use, 2 left, 1 refused: ${resolve(refused)} (access denied))`);
});
