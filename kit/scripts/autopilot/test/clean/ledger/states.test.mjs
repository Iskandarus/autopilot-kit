import '../../support/temp.mjs';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { ledgerPath } from '../../../leftovers/ledger.mjs';
import { steps } from '../../../skill.mjs';
import { put } from '../support.mjs';
import { entry, exampleProject, ledgerEntries, ledgerText, leftover, writeLedger } from './support.mjs';

const NOW_MS = Date.parse('2026-12-09T08:00:00.000Z');
const AT = '2026-12-09T08:00:00.000Z';
const LIVE = 4242;
const DEAD = 5151;

let project;
let calls;

beforeEach(() => {
  project = exampleProject();
  calls = [];
});

afterEach(() => {
  mock.restoreAll();
  project.restore();
});

const busy = (path) => Object.assign(new Error(`resource busy or locked, rmdir '${path}'`), { code: 'EBUSY' });

/** A context whose `alive` and `remove` record each call; `failures` maps a path to the error its removal throws, `before` runs ahead of that throw. */
function contextWith({ failures = new Map(), before = () => {} } = {}) {
  return {
    root: project.repos.root,
    now: NOW_MS,
    alive: (pid) => {
      calls.push({ alive: pid });
      return pid === LIVE;
    },
    remove: (path, options) => {
      calls.push({ remove: path });
      if (failures.has(path)) {
        before(path);
        throw failures.get(path);
      }
      rmSync(path, options);
    },
  };
}

const clean = (context, ...args) => steps.clean(context, args);
const removedPaths = () => calls.flatMap((call) => ('remove' in call ? [call.remove] : []));
const aliveCalls = () => calls.flatMap((call) => ('alive' in call ? [call.alive] : []));
const leftNextToLedger = () => readdirSync(dirname(ledgerPath())).filter((name) => name.endsWith('.tmp') || name.endsWith('.lock'));
const asWritten = (entries) => JSON.stringify(entries, null, 2);

const liveStates = [
  ['in use', { state: 'in use' }],
  ['left', { state: 'left' }],
  ['refused with attempts 1', { state: 'refused', attempts: 1 }],
];

for (const [name, fields] of liveStates) {
  test(`TC-clean-ledger-states-01 an entry ${name} whose process is alive is kept and never removed while the dead one goes`, async () => {
    const a = leftover(project, 'qa-emulator', 300);
    const b = leftover(project, 'qa-old', 1200);
    const entryA = entry(a, { ...fields, pid: LIVE });
    writeLedger([entryA, entry(b, { state: 'left' })]);
    const context = contextWith();

    const listed = await clean(context);
    const removed = await clean(context, '--yes');

    for (const answer of [listed, removed]) {
      assert.ok(answer.ledger.kept.some((item) => item.path === a && item.reason === 'in use by process 4242'), JSON.stringify(answer.ledger.kept));
      assert.deepEqual(answer.ledger.listed, [{ path: b, kind: 'folder', bytes: 1200 }]);
      assert.equal(answer.ledger.bytes, 1200);
    }
    assert.equal(removed.ok, true);
    assert.ok(removed.removed.includes(b));
    assert.ok(!removed.removed.includes(a));
    assert.equal(removed.freedBytes, 1200);
    assert.ok(!removedPaths().includes(a));
    assert.equal(existsSync(join(a, 'data.bin')), true);
    assert.equal(ledgerText(), asWritten([entryA]));
    const firstRemove = calls.findIndex((call) => 'remove' in call);
    const lastAlive = calls.findLastIndex((call) => 'alive' in call);
    assert.ok(firstRemove > lastAlive, JSON.stringify(calls));
  });
}

const nested = [
  ['a dead parent holds a live entry', (parent) => [
    [parent, { state: 'left' }],
    [join(parent, 'emu'), { state: 'in use', pid: LIVE }],
  ], (parent) => [
    { path: join(parent, 'emu'), reason: 'in use by process 4242' },
    { path: parent, reason: 'holds a path that stays' },
  ]],
  ['a dead entry lies inside a live parent', (parent) => [
    [parent, { state: 'in use', pid: LIVE }],
    [join(parent, 'build'), { state: 'left' }],
  ], (parent) => [
    { path: parent, reason: 'in use by process 4242' },
    { path: join(parent, 'build'), reason: 'inside a path that stays' },
  ]],
];

for (const [name, layout, expected] of nested) {
  test(`TC-clean-ledger-states-02 ${name}: both are kept and nothing is removed`, async () => {
    const parent = leftover(project, 'qa-parent', 100);
    const pairs = layout(parent);
    for (const [path] of pairs) put(join(path, 'data.bin'), 50);
    writeLedger(pairs.map(([path, fields]) => entry(path, fields)));
    const before = ledgerText();

    const answer = await clean(contextWith(), '--yes');

    assert.deepEqual(answer.ledger.listed, []);
    assert.deepEqual(answer.ledger.kept, expected(parent));
    assert.deepEqual(removedPaths(), []);
    assert.deepEqual(answer.removed, []);
    assert.equal(answer.ok, true);
    assert.equal(ledgerText(), before);
  });
}

const deadOrNone = [
  ['in use with a dead pid', { state: 'in use', pid: DEAD }],
  ['left with a dead pid', { state: 'left', pid: DEAD }],
  ['refused with attempts 1 and no pid', { state: 'refused', attempts: 1 }],
  ['in use with no pid', { state: 'in use' }],
];

for (const [name, fields] of deadOrNone) {
  test(`TC-clean-ledger-states-03 an entry ${name} is listed as before and removed`, async () => {
    const path = leftover(project, 'qa-dead', 500);
    writeLedger([entry(path, fields)]);
    const context = contextWith();

    const listed = await clean(context);
    assert.deepEqual(listed.ledger.listed, [{ path, kind: 'folder', bytes: 500 }]);
    assert.deepEqual(listed.ledger.kept, []);

    const removed = await clean(context, '--yes');
    assert.equal(removed.ok, true);
    assert.ok(removed.removed.includes(path));
    assert.equal(existsSync(path), false);
    assert.deepEqual(ledgerEntries(), []);
    const asked = aliveCalls();
    if (Number.isInteger(fields.pid)) {
      assert.ok(asked.length > 0);
      assert.ok(asked.every((pid) => pid === fields.pid), JSON.stringify(asked));
    } else {
      assert.deepEqual(asked, []);
    }
  });
}

/** X fails with EBUSY, Y goes, Z is kept for the owner. */
function lockedSetup() {
  const x = leftover(project, 'qa-locked', 400);
  const y = leftover(project, 'qa-old', 1200);
  const z = leftover(project, 'qa-evidence', 300);
  const entries = { x: entry(x, { state: 'left' }), y: entry(y, { state: 'left' }), z: entry(z, { keep: 'evidence' }) };
  writeLedger([entries.x, entries.y, entries.z]);
  return { x, y, z, entries, reason: `EBUSY: resource busy or locked, rmdir '${x}'` };
}

const refusedAs = (written, reason, attempts) => ({ ...written, state: 'refused', refusal: { reason, at: AT, by: 'clean' }, refusedAt: AT, attempts });

test('TC-clean-ledger-states-04 a failed removal marks the entry refused, names it in ledger.refused and leaves the other entries', async () => {
  const { x, y, entries, reason } = lockedSetup();

  const answer = await clean(contextWith({ failures: new Map([[x, busy(x)]]) }), '--yes');

  assert.equal(answer.ok, false);
  assert.equal(answer.reason, 'Some paths were not removed.');
  assert.ok(answer.failed.some((item) => item.path === x), JSON.stringify(answer.failed));
  assert.deepEqual(answer.ledger.refused, [{ path: x, reason }]);
  assert.equal(existsSync(y), false);
  assert.equal(existsSync(x), true);
  assert.equal(ledgerText(), asWritten([refusedAs(entries.x, reason, 1), entries.z]));
  assert.deepEqual(leftNextToLedger(), []);
});

const attemptCases = [
  ['refused with attempts 2', { state: 'refused', attempts: 2, refusal: { reason: 'old', at: '2026-12-01T10:00:00.000Z', by: 'sess-old', extra: true }, refusedAt: '2026-12-01T10:00:00.000Z' }, 3],
  ['refused with no attempts', { state: 'refused', refusal: { reason: 'old', at: '2026-12-01T10:00:00.000Z', by: 'sess-old', extra: true }, refusedAt: '2026-12-01T10:00:00.000Z' }, 2],
  ['in use with a dead pid and no attempts', { state: 'in use', pid: DEAD }, 1],
];

for (const [name, fields, attempts] of attemptCases) {
  test(`TC-clean-ledger-states-05 an entry ${name} counts ${attempts} attempts and its refusal is replaced whole`, async () => {
    const path = leftover(project, 'qa-stuck', 200);
    const written = entry(path, fields);
    writeLedger([written]);
    const error = Object.assign(new Error('operation not permitted'), { code: 'EPERM' });

    await clean(contextWith({ failures: new Map([[path, error]]) }), '--yes');

    assert.deepEqual(ledgerEntries(), [refusedAs(written, 'EPERM: operation not permitted', attempts)]);
  });
}

const reasonCases = [
  ['a code and a plain message', Object.assign(new Error('operation not permitted'), { code: 'EPERM' }), 'EPERM: operation not permitted'],
  ['a message that starts with its code', Object.assign(new Error("EBUSY: resource busy or locked, rmdir 'P'"), { code: 'EBUSY' }), "EBUSY: resource busy or locked, rmdir 'P'"],
  ['no code', new Error('boom'), 'UNKNOWN: boom'],
];

for (const [name, error, reason] of reasonCases) {
  test(`TC-clean-ledger-states-05 an error with ${name} gives the reason ${reason}`, async () => {
    const path = leftover(project, 'qa-stuck', 200);
    writeLedger([entry(path, { state: 'left' })]);

    const answer = await clean(contextWith({ failures: new Map([[path, error]]) }), '--yes');

    assert.equal(ledgerEntries()[0].refusal.reason, reason);
    assert.deepEqual(answer.ledger.refused, [{ path, reason }]);
  });
}

test('TC-clean-ledger-states-05 a 400-character message gives a reason of at most 300 characters', async () => {
  const path = leftover(project, 'qa-stuck', 200);
  writeLedger([entry(path, { state: 'left' })]);
  const error = Object.assign(new Error('m'.repeat(400)), { code: 'EPERM' });

  await clean(contextWith({ failures: new Map([[path, error]]) }), '--yes');

  const { reason } = ledgerEntries()[0].refusal;
  assert.ok(reason.length <= 300, String(reason.length));
  assert.ok(reason.startsWith('EPERM: mmm'), reason);
});

test('TC-clean-ledger-states-06 an entry another session writes during the removal stays when the failed one is marked refused', async () => {
  const { x, entries, reason } = lockedSetup();
  const w = leftover(project, 'qa-new', 100);
  const entryW = entry(w, { state: 'in use' });
  const before = () => writeLedger([...ledgerEntries(), entryW]);

  await clean(contextWith({ failures: new Map([[x, busy(x)]]), before }), '--yes');

  assert.equal(ledgerText(), asWritten([refusedAs(entries.x, reason, 1), entries.z, entryW]));
  assert.ok(!removedPaths().includes(w));
  assert.equal(existsSync(join(w, 'data.bin')), true);
});
