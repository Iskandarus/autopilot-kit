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
