process.env.TZ = 'UTC';
process.env.CLAUDE_CODE_SESSION_ID = 'S1';
import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const SHA = '5e1f00d0000000000000000000000000000000aa';
const BRANCH = 'ops/demo-gates';
const clockAt = (iso) => mock.timers.enable({ apis: ['Date'], now: new Date(iso) });

let service;
let github;
let context;

const folder = () => join(github.commonDir, 'autopilot');
const names = () => readdirSync(folder()).filter((name) => name.startsWith('run-') && name.endsWith('.md')).sort();
const lines = (path) => readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line));

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: 7401, title: 'Gates', status: 'progress' }, { issue: 7402, title: 'Bug', status: 'test' }, { issue: 7403, title: 'Q', status: 'progress' }] });
  github = fakeGitHub({
    originMain: SHA,
    issues: { 7401: { state: 'OPEN', labels: [], title: 'Gates' }, 7402: { state: 'OPEN', labels: [], title: 'Bug' }, 7403: { state: 'OPEN', labels: [], title: 'Q' } },
    board: { 7401: 'In progress', 7402: 'In test', 7403: 'In progress' },
    pulls: { 55: { branch: BRANCH } },
  });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  worktreeFolder(context.root, BRANCH);
});

afterEach(async () => {
  mock.timers.reset();
  await service.close();
});

test('TC-run-journal-01 start creates the run file for the local time, prints its path and the events path', async () => {
  clockAt('2026-10-16T14:05:00.000Z');

  const result = await steps.start(context);

  const path = join(folder(), 'run-2026-10-16-1405.md');
  assert.equal(result.journal, path);
  assert.equal(result.events, join(folder(), 'run-2026-10-16-1405.events.jsonl'));
  const text = readFileSync(path, 'utf8');
  assert.equal(text.split('\n')[0], 'Status: running');
  for (const heading of ['## Open items', '## State', '## Previous session', '## This session']) assert.ok(text.includes(heading), heading);
});

test('TC-run-journal-01 start continues the newest run not marked finished and leaves it untouched', async () => {
  mkdirSync(folder(), { recursive: true });
  writeFileSync(join(folder(), 'run-2026-10-15-0900.md'), 'Status: running\n# Autopilot run 2026-10-15 09:00\nnotes\n');
  writeFileSync(join(folder(), 'run-2026-10-16-0800.md'), 'Status: finished\n# Autopilot run 2026-10-16 08:00\n');
  clockAt('2026-10-16T15:30:00.000Z');

  const result = await steps.start(context);

  assert.equal(result.journal, join(folder(), 'run-2026-10-15-0900.md'));
  assert.equal(readFileSync(result.journal, 'utf8'), 'Status: running\n# Autopilot run 2026-10-15 09:00\nnotes\n');
  assert.deepEqual(names(), ['run-2026-10-15-0900.md', 'run-2026-10-16-0800.md']);
});

test('TC-run-journal-01 start opens a new run when every file is finished, and a second start in the same minute reuses it', async () => {
  mkdirSync(folder(), { recursive: true });
  writeFileSync(join(folder(), 'run-2026-10-15-0900.md'), 'Status: finished\n');
  clockAt('2026-10-16T15:30:00.000Z');

  const first = await steps.start(context);
  const content = readFileSync(first.journal, 'utf8');
  const second = await steps.start(context);

  assert.equal(first.journal, join(folder(), 'run-2026-10-16-1530.md'));
  assert.equal(second.journal, first.journal);
  assert.equal(readFileSync(second.journal, 'utf8'), content);
  assert.equal(names().length, 2);
});

test('TC-run-journal-02 the steps and log write the judgment events with the time of the clock', async () => {
  clockAt('2026-10-16T14:05:00.000Z');
  const { events } = await steps.start(context);

  assert.equal((await steps.baseline(context)).result, 'pass');
  assert.deepEqual(await steps.ready(context, ['7401', '55', 'x']), { ok: true });
  await steps.reopen(context, ['7402', 'bug']);
  await steps.ask(context, ['7403', 'q', 'A (recommended)']);
  assert.deepEqual(await steps.log(context, ['triage', '{"issue":7401,"fixed":2,"rejected":1}']), { ok: true });

  const at = '2026-10-16T14:05:00.000Z';
  assert.deepEqual(lines(events), [
    { ts: at, event: 'session_start', session: 'S1' },
    { ts: at, event: 'baseline', result: 'pass', sha: SHA },
    { ts: at, event: 'ready', issue: 7401, pr: 55, session: 'S1' },
    { ts: at, event: 'reopen', issue: 7402 },
    { ts: at, event: 'ask', issue: 7403, question: 'q', session: 'S1' },
    { ts: at, event: 'triage', issue: 7401, fixed: 2, rejected: 1 },
  ]);
});

test('TC-run-journal-02 a refused ready, an unknown event and bad JSON add no line', async () => {
  clockAt('2026-10-16T14:05:00.000Z');
  const { events } = await steps.start(context);
  github.pulls[55].state = 'CLOSED';

  assert.equal((await steps.ready(context, ['7401', '55', 'x'])).ok, false);
  const unknown = await steps.log(context, ['nothing', '{}']);
  const broken = await steps.log(context, ['review', 'not json']);

  assert.equal(unknown.ok, false);
  assert.equal(broken.ok, false);
  assert.equal(existsSync(events), true);
  assert.deepEqual(lines(events).map(({ event }) => event), ['session_start']);
});

test('run_finished marks the journal finished so the next start opens a new one', async () => {
  clockAt('2026-10-16T14:05:00.000Z');
  const { journal } = await steps.start(context);

  await steps.log(context, ['run_finished', '{}']);

  assert.equal(readFileSync(journal, 'utf8').split('\n')[0], 'Status: finished');
  mock.timers.reset();
  clockAt('2026-10-16T16:00:00.000Z');
  assert.equal((await steps.start(context)).journal, join(folder(), 'run-2026-10-16-1600.md'));
});
