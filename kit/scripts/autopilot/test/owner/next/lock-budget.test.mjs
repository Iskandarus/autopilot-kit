import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { dropLock, resourcesDir, takeLock } from '../../../resources/store.mjs';
import { openState } from '../../../service/state.mjs';
import { steps, withStop } from '../../../skill.mjs';
import { LOCK_HELD, heldLock } from '../../service/state/held-lock.mjs';
import { failure, replaceFs } from '../../service/state/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const ISSUES = [7411, 7412, 7413, 7414, 7415, 7416, 7417];
const HALF_OF_A_STEP_MS = 300_000;
const LET_GO_AFTER_MS = 225_000;
const MERGED = { ok: true, sha: 'abc1234', refusal: null, reason: null };
const pullOf = (issue) => issue + 100;

let service;
let github;
let context;
let lock;
let started;

beforeEach(async () => {
  service = await fakeService({ rows: ISSUES.map((issue) => ({ issue, title: `Task ${issue}`, status: 'owner' })) });
  github = fakeGitHub({
    issues: Object.fromEntries(ISSUES.map((issue) => [issue, { state: 'OPEN', labels: [] }])),
    board: Object.fromEntries(ISSUES.map((issue) => [issue, 'Waiting for owner'])),
    pulls: Object.fromEntries(ISSUES.map((issue) => [pullOf(issue), { branch: `core/task-${issue}`, closes: [issue] }])),
  });
  const folder = mainFolder();
  lock = heldLock(folder);
  context = { ...folder, service: service.client(), stateLock: lock.clock };
  started = lock.clock.now();
});

afterEach(() => service.close());

const waited = () => lock.clock.now() - started;
const idsOf = (list) => list.map(({ id }) => id);
const answerAll = (issues = ISSUES) => issues.map((issue) => service.addEvent('answer', { issue, data: { kind: 'option', option: 0, text: `Name ${issue}` } }));
const ackedIds = () => service.state.requests.flatMap((request) => request.match(/^POST \/api\/events\/(\d+)\/ack$/)?.[1] ?? []).map(Number);

test('TC-next-keeps-events-03 seven answers under a held lock are answered within half of a step, and the next next takes them all once', async () => {
  const events = answerAll();
  lock.hold();

  const held = await steps.next(context);

  assert.ok(waited() < HALF_OF_A_STEP_MS, `waited ${waited()} ms`);
  assert.deepEqual(idsOf(held.failed), [1, 2, 3]);
  for (const { reason } of held.failed) assert.match(reason, LOCK_HELD);
  assert.deepEqual(held.notReached, events.slice(3).map(({ id, issue }) => ({ id, kind: 'answer', issue })));
  assert.deepEqual(held.answered, []);
  assert.match(held.stateNotKept, /service\.json could not be used: this step has waited 240 s in all/);
  assert.deepEqual(ackedIds(), []);
  assert.deepEqual(github.comments, []);
  assert.deepEqual([...new Set(github.board.values())], ['Waiting for owner']);

  lock.release();
  const result = await steps.next(context);

  assert.deepEqual(result.answered.map(({ issue }) => issue), ISSUES);
  assert.deepEqual(result.failed, []);
  assert.equal('notReached' in result, false);
  assert.deepEqual(ackedIds(), idsOf(events));
  assert.equal(github.comments.length, ISSUES.length);
});

test('TC-next-keeps-events-04 a stop sent after answers that wait for a held lock is carried out, and the answers are offered again', async () => {
  const answered = ISSUES.slice(0, 3);
  const answers = answerAll(answered);
  const stop = service.addEvent('stop', { data: { mode: 'now' } });
  lock.hold();

  const result = withStop(context, await steps.next(context));

  assert.equal(result.stop, 'now');
  assert.deepEqual(['todo', 'reopened', 'backlog'].filter((list) => list in result), []);
  assert.deepEqual(idsOf(result.failed), idsOf(answers));
  assert.equal('notReached' in result, false);
  assert.deepEqual(ackedIds(), [stop.id]);
  assert.ok(openState(context.stateDir).data.lastSeen < answers[0].id);

  lock.release();
  const again = await steps.next(context);

  assert.deepEqual(again.answered.map(({ issue }) => issue), answered);
  assert.deepEqual(ackedIds(), [stop.id, ...idsOf(answers)]);
});

test('a stop behind events not reached that cannot be carried out is in failed and stays with the service', async (t) => {
  const events = answerAll();
  const stop = service.addEvent('stop', { data: { mode: 'now' } });
  replaceFs(t, 'writeFileSync', (original) => (path, ...rest) => {
    if (String(path).endsWith('STOP_NOW')) throw failure('EACCES');
    return original(path, ...rest);
  });
  lock.hold();

  const result = withStop(context, await steps.next(context));

  assert.equal('stop' in result, false);
  assert.deepEqual(idsOf(result.failed), [1, 2, 3, stop.id]);
  assert.match(result.failed.at(-1).reason, /^EACCES/);
  assert.deepEqual(idsOf(result.notReached), idsOf(events.slice(3)));
  assert.deepEqual(ackedIds(), []);
});

test('a lock let go late in the budget keeps the answer it let through, and the last event seen stays before the ones not reached', async () => {
  const events = answerAll();
  lock.hold();
  const { clock } = lock;
  context.stateLock = {
    now: clock.now,
    wait(ms) {
      clock.wait(ms);
      if (waited() === LET_GO_AFTER_MS) lock.release();
    },
  };

  const late = await steps.next(context);

  assert.deepEqual(idsOf(late.failed), [1, 2]);
  assert.deepEqual(late.answered.map(({ issue }) => issue), [ISSUES[2]]);
  assert.deepEqual(idsOf(late.notReached), [4, 5, 6, 7]);
  assert.deepEqual(ackedIds(), [3]);
  assert.equal(openState(context.stateDir).data.lastSeen, 3);

  const result = await steps.next(context);

  assert.deepEqual(result.answered.map(({ issue }) => issue), ISSUES.filter((issue) => issue !== ISSUES[2]));
  assert.deepEqual(ackedIds().sort(), idsOf(events));
});

test('the waits for the lock of the ledger come out of the same budget, and a merge not reached is left whole', async () => {
  const events = ISSUES.map((issue) => service.addEvent('merge', { issue, pr: pullOf(issue), data: MERGED }));
  mkdirSync(resourcesDir(), { recursive: true });
  const ledgerLock = join(resourcesDir(), 'leftovers.json.lock');
  const nonce = takeLock(ledgerLock);
  let time = Date.now();
  const from = time;
  const refresh = () => utimesSync(ledgerLock, time / 1000, time / 1000);
  context.ledgerLock = { now: () => time, wait: () => { time += 5000; refresh(); } };

  const result = await steps.next(context);
  dropLock(ledgerLock, nonce);

  assert.ok(time - from < HALF_OF_A_STEP_MS, `waited ${time - from} ms`);
  assert.deepEqual(result.merged.map(({ issue, ledger }) => [issue, ledger.ok]), ISSUES.slice(0, 3).map((issue) => [issue, false]));
  assert.deepEqual(idsOf(result.notReached), idsOf(events.slice(3)));
  assert.deepEqual(ackedIds(), idsOf(events.slice(0, 3)));
  assert.deepEqual(ISSUES.map((issue) => github.board.get(issue)), [...Array(3).fill('Done'), ...Array(4).fill('Waiting for owner')]);
  assert.equal(openState(context.stateDir).data.lastSeen, 3);
});
