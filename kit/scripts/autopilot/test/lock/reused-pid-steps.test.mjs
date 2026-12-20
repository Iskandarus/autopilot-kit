import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { HOST, takeLock } from '../../service/lock.mjs';
import { steps } from '../../skill.mjs';
import { BRANCH, ISSUE, contextOf, serviceWithRow } from '../solo/support.mjs';
import { fakeClock } from '../support/clock/fake-clock.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { processRow, processTable } from './process-table.mjs';

const T = '2026-12-14T10:00:00.000Z';
const P = process.ppid;
const AFTER = '2026-12-14T11:00:00.000Z';
const BEFORE = '2026-12-14T09:59:00.000Z';
const HELD = `the run's host holds the autopilot lock (pid ${P}, since ${T})`;
const NO_REFS = 'git rev-parse --verify';

let service;

afterEach(() => service?.close());

async function arrange(rows) {
  service = await serviceWithRow('todo');
  const github = fakeGitHub({ board: { [ISSUE]: 'Todo' }, failing: [NO_REFS] });
  const processes = processTable(rows);
  const context = { ...contextOf(service), processes, clock: fakeClock({ stepped: true }) };
  const lockFile = join(context.stateDir, 'lock.json');
  mkdirSync(context.stateDir, { recursive: true });
  writeFileSync(lockFile, JSON.stringify({ holder: 'relay', pid: P, at: T }));
  return { context, github, processes, lockFile, lockBytes: () => readFileSync(lockFile, 'utf8') };
}

const holderIn = (bytes) => JSON.parse(bytes).holder;
const beginHere = (context) => steps.begin(context, [String(ISSUE), BRANCH, '--here']);
const switches = (github) => github.commands.filter((line) => line.startsWith('git switch'));

test('TC-relay-lock-reused-pid-03 next of a chat goes on and takes the lock when the pid belongs to a later process', async () => {
  const { context, lockBytes } = await arrange([processRow(P, AFTER)]);

  const result = await steps.next(context);

  assert.equal(result.stop, undefined);
  assert.notEqual(result.ok, false, result.reason);
  assert.equal(holderIn(lockBytes()), 'chat');
});

test('TC-relay-lock-reused-pid-03 wait of a chat goes on and takes the lock when the pid belongs to a later process', async () => {
  const { context, lockBytes } = await arrange([processRow(P, AFTER)]);
  service.addEvent('note', { data: { text: 'Hello.' } });

  assert.deepEqual(await steps.wait(context, ['1']), { ownerActed: true });

  assert.equal(holderIn(lockBytes()), 'chat');
});

test('TC-relay-lock-reused-pid-03 begin --here opens the branch when the pid belongs to a later process', async () => {
  const { context } = await arrange([processRow(P, AFTER)]);

  const result = await beginHere(context);

  assert.deepEqual([result.ok, result.here], [true, true], result.reason);
});

for (const [step, act] of [['next', (context) => steps.next(context)], ['wait', (context) => steps.wait(context, ['1'])]]) {
  test(`TC-relay-lock-reused-pid-03 ${step} of a chat stops over the lock of a live relay and acts on nothing`, async () => {
    const { context, lockBytes } = await arrange([processRow(P, BEFORE)]);
    const before = lockBytes();
    service.addEvent('note', { data: { text: 'Hello.' } });

    const result = await act(context);

    assert.equal(result.stop, 'now');
    assert.ok(result.reason.startsWith(`Stopped: ${HELD}`), result.reason);
    assert.deepEqual(service.state.events.map(({ acked }) => acked), [false]);
    assert.equal(lockBytes(), before);
  });
}

test('TC-relay-lock-reused-pid-03 begin --here refuses over the lock of a live relay', async () => {
  const { context, lockBytes } = await arrange([processRow(P, BEFORE)]);
  const before = lockBytes();

  const result = await beginHere(context);

  assert.equal(result.ok, false);
  assert.ok(result.reason.startsWith(`Not opened here: ${HELD}`), result.reason);
  assert.equal(lockBytes(), before);
});

const NEW_LOCK = { holder: 'relay', pid: process.pid, at: '2026-12-14T12:00:00.000Z' };
const NEW_HELD = `the run's host holds the autopilot lock (pid ${process.pid}, since ${NEW_LOCK.at})`;

async function arrangeTakenDuringRead() {
  const taken = {};
  const arranged = await arrange((read) => {
    if (read === 1) writeFileSync(taken.file, JSON.stringify(NEW_LOCK));
    return [processRow(P, AFTER), processRow(process.pid, '2026-12-14T11:59:59.000Z')];
  });
  taken.file = arranged.lockFile;
  return arranged;
}

for (const [step, refused, opening] of [['start', { ok: false }, 'Not started: '], ['next', { ok: false, stop: 'now' }, 'Stopped: ']]) {
  test(`TC-relay-lock-reused-pid-05 ${step} of a chat is refused over the lock a new relay took while the process list was read`, async () => {
    const { context, processes, lockBytes } = await arrangeTakenDuringRead();

    const { ok, stop, reason } = await steps[step](context);

    assert.deepEqual({ ok, ...(stop ? { stop } : {}) }, refused);
    assert.ok(reason.startsWith(`${opening}${NEW_HELD}`), reason);
    assert.equal(processes.reads(), 2);
    assert.deepEqual(JSON.parse(lockBytes()), NEW_LOCK);
  });
}

test('TC-relay-lock-reused-pid-08 begin --here is refused over the lock a new relay took while the process list was read, and the main folder stays on its branch', async () => {
  const { context, github, processes, lockBytes } = await arrangeTakenDuringRead();

  const result = await beginHere(context);

  assert.equal(result.ok, false);
  assert.ok(result.reason?.startsWith(`Not opened here: ${NEW_HELD}`), result.reason);
  assert.equal(processes.reads(), 2);
  assert.deepEqual(switches(github), []);
  assert.deepEqual(JSON.parse(lockBytes()), NEW_LOCK);
});

test('a relay is refused over the lock an editor chat took while the process list was read', () => {
  const { stateDir } = mainFolder();
  const lockFile = join(stateDir, 'lock.json');
  const now = Date.parse('2026-12-14T12:00:00.000Z');
  const ofChat = { holder: 'chat', pid: 7, at: new Date(now).toISOString() };
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(lockFile, JSON.stringify({ holder: 'relay', pid: P, at: T }));
  const processes = processTable(() => {
    writeFileSync(lockFile, JSON.stringify(ofChat));
    return [processRow(P, AFTER)];
  });

  const result = takeLock(stateDir, HOST, { now, take: processes.take });

  assert.deepEqual(result, { ok: false, lock: ofChat });
  assert.equal(processes.reads(), 1);
  assert.deepEqual(JSON.parse(readFileSync(lockFile, 'utf8')), ofChat);
});

test('TC-relay-lock-reused-pid-06 start of a chat asks for the process list with a limit of 30 seconds', async () => {
  const { context, processes } = await arrange([processRow(P, BEFORE)]);

  await steps.start(context);

  assert.deepEqual(processes.options, [{ timeoutMs: 30000 }]);
});
