import { TEMP } from '../../support/temp.mjs';
import { existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { put } from '../support.mjs';
import { NOW, entry, exampleProject, ledgerEntries, ledgerText, leftover, localShare, realPathIs, writeLedger } from './support.mjs';

let project;

beforeEach(() => {
  project = exampleProject();
});

afterEach(() => {
  mock.restoreAll();
  project.restore();
});

const clean = (...args) => steps.clean({ root: project.repos.root, now: Date.now() }, args);

const byPath = (items) => [...items].sort((a, b) => a.path.localeCompare(b.path));

const inner = (folder, name, bytes = 10) => {
  const path = join(folder, name);
  put(join(path, 'data.bin'), bytes);
  return path;
};

function nested() {
  const old = leftover(project, 'qa-old', 1200);
  const kept = leftover(project, 'kept', 50);
  const fresh = leftover(project, 'qa-new', 500);
  const paths = {
    old,
    ev: inner(old, 'ev'),
    run2: inner(old, 'run-2'),
    x: inner(old, 'x'),
    kept,
    keptOld: inner(kept, 'old'),
    fresh,
    sub: inner(fresh, 'sub', 300),
  };
  const entries = [
    entry(paths.old),
    entry(paths.ev, { keep: 'evidence' }),
    entry(paths.run2, { session: NOW }),
    entry(paths.x, { project: 'other' }),
    entry(paths.keptOld),
    entry(paths.kept, { keep: 'evidence' }),
    entry(paths.fresh),
    entry(paths.sub),
  ];
  writeLedger(entries);
  return { paths, entries };
}

test('TC-clean-leftovers-ledger-05 a listed path that holds or lies inside a path that stays is kept, and a nested listed path is listed and counted once', async () => {
  const { paths, entries } = nested();
  const ledger = ledgerText();

  const listed = await clean();

  assert.deepEqual(listed.ledger.listed, [{ path: paths.fresh, kind: 'folder', bytes: 800 }]);
  assert.equal(listed.ledger.bytes, 800);
  assert.deepEqual(byPath(listed.ledger.kept), byPath([
    { path: paths.old, reason: 'holds a path that stays' },
    { path: paths.ev, reason: 'kept for the owner' },
    { path: paths.keptOld, reason: 'inside a path that stays' },
    { path: paths.kept, reason: 'kept for the owner' },
  ]));
  assert.equal(ledgerText(), ledger);

  const removed = await clean('--yes');

  assert.equal(removed.ok, true);
  assert.deepEqual(removed.removed, [paths.fresh]);
  assert.equal(removed.freedBytes, 800);
  assert.equal(existsSync(paths.fresh), false);
  assert.deepEqual(ledgerEntries(), entries.slice(0, 6));
  for (const name of ['old', 'ev', 'run2', 'x', 'kept', 'keptOld']) assert.equal(existsSync(join(paths[name], 'data.bin')), true, name);
});

test('TC-clean-leftovers-ledger-05 a listed path inside a folder kept for holding a path that stays is kept too', async () => {
  const { paths, entries } = nested();
  const build = inner(paths.old, 'build', 40);
  writeLedger([...entries, entry(build)]);

  const removed = await clean('--yes');

  assert.deepEqual(removed.ledger.kept.find(({ path }) => path === build), { path: build, reason: 'inside a path that stays' });
  assert.deepEqual(removed.removed, [paths.fresh]);
  assert.equal(existsSync(join(build, 'data.bin')), true);
});

test('TC-clean-leftovers-ledger-05 a listed path that is the path of an entry of the current session is kept', async () => {
  const old = leftover(project, 'qa-old', 1200);
  writeLedger([entry(old), entry(old, { session: NOW })]);

  const removed = await clean('--yes');

  assert.deepEqual(removed.ledger.listed, []);
  assert.deepEqual(removed.ledger.kept, [{ path: old, reason: 'holds a path that stays' }]);
  assert.deepEqual(removed.removed, []);
  assert.equal(existsSync(join(old, 'data.bin')), true);
});

test('TC-clean-leftovers-ledger-05 a path that stays written through a junction into a listed folder keeps that folder', async () => {
  const old = leftover(project, 'qa-old', 1200);
  const ev = inner(old, 'ev');
  const way = join(TEMP, 'qa-way');
  symlinkSync(old, way, process.platform === 'win32' ? 'junction' : 'dir');
  project.made.push(way);
  writeLedger([entry(old), entry(join(way, 'ev'), { keep: 'evidence' })]);

  const removed = await clean('--yes');

  assert.deepEqual(removed.ledger.listed, []);
  assert.deepEqual(removed.ledger.kept.find(({ path }) => path === old), { path: old, reason: 'holds a path that stays' });
  assert.deepEqual(removed.removed, []);
  assert.equal(existsSync(join(ev, 'data.bin')), true);
});

const incomparable = [
  ['the share path of a staying entry of another project', (old) => [entry(`\\\\localhost\\${old[0].toLowerCase()}$${old.slice(2)}\\ev`, { project: 'other' })], process.platform !== 'win32'],
  ['the relative path of a staying entry of the current session', () => [entry('qa-old/ev', { session: NOW })], false],
  ['the drive-letter path of a staying entry whose real path is a share', (old) => {
    const ev = join(old, 'ev');
    realPathIs(ev, localShare(ev));
    return [entry(ev, { project: 'other' })];
  }, process.platform !== 'win32'],
];

for (const [name, staying, skip] of incomparable) {
  test(`TC-clean-leftovers-ledger-08 ${name} keeps every path that would be listed and nothing is removed`, { skip }, async () => {
    const old = leftover(project, 'qa-old', 1200);
    inner(old, 'ev');
    const fresh = leftover(project, 'qa-new', 800);
    const stays = staying(old);
    writeLedger([entry(old), ...stays, entry(fresh)]);
    const ledger = ledgerText();
    const reason = `a path that stays cannot be compared: ${stays[0].path}`;
    const calls = [];
    const context = { root: project.repos.root, now: Date.now(), remove: (path) => calls.push(path) };

    const listed = await steps.clean(context, []);
    const removed = await steps.clean(context, ['--yes']);

    for (const answer of [listed, removed]) {
      assert.equal(answer.ok, true);
      assert.deepEqual(answer.ledger.listed, []);
      assert.deepEqual(answer.ledger.kept.filter((item) => item.reason === reason), [{ path: old, reason }, { path: fresh, reason }]);
    }
    assert.deepEqual([calls, removed.removed], [[], []]);
    assert.equal(ledgerText(), ledger);
  });
}
