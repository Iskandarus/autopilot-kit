import { TEMP } from '../../support/temp.mjs';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { ledgerPath } from '../../../leftovers/ledger.mjs';
import { steps } from '../../../skill.mjs';
import { HOUR_MS, put, rmQuiet, touch } from '../support.mjs';
import { NOW, entry, exampleProject, ledgerEntries, ledgerText, leftover, writeLedger } from './support.mjs';

let project;
let paths;
let entries;

beforeEach(() => {
  project = exampleProject();
  paths = {
    old: leftover(project, 'qa-old', 1200),
    evidence: leftover(project, 'qa-evidence', 300),
    now: leftover(project, 'qa-now', 400),
    other: leftover(project, 'qa-other', 500),
    loose: leftover(project, 'qa-loose', 600),
  };
  entries = [
    entry(paths.old),
    entry(paths.evidence, { keep: 'evidence' }),
    entry(paths.now, { session: NOW }),
    entry(paths.other, { project: 'other' }),
    (({ session, ...rest }) => rest)(entry(paths.loose)),
  ];
  writeLedger(entries);
});

afterEach(() => {
  mock.restoreAll();
  project.restore();
});

const clean = (...args) => steps.clean({ root: project.repos.root, now: Date.now() }, args);

test('TC-clean-leftovers-ledger-01 clean lists the entry of the earlier session, keeps the kept and the sessionless ones and removes nothing', async () => {
  const before = ledgerText();

  const answer = await clean();

  assert.equal(answer.ok, true);
  assert.equal(answer.removedNothing, true);
  assert.deepEqual(answer.ledger.listed, [{ path: paths.old, kind: 'folder', bytes: 1200 }]);
  assert.deepEqual(answer.ledger.kept, [{ path: paths.evidence, reason: 'kept for the owner' }, { path: paths.loose, reason: 'no session' }]);
  const shown = JSON.stringify(answer);
  assert.ok(!shown.includes('qa-now') && !shown.includes('qa-other'), shown);
  for (const path of Object.values(paths)) assert.equal(existsSync(path), true, path);
  assert.equal(ledgerText(), before);
});

test('TC-clean-leftovers-ledger-02 clean --yes removes the listed path and drops its entry, and leaves every other entry and path', async () => {
  const answer = await clean('--yes');

  assert.equal(answer.ok, true);
  assert.equal(existsSync(paths.old), false);
  assert.deepEqual(ledgerEntries(), entries.slice(1));
  assert.ok(answer.removed.includes(paths.old));
  assert.equal(answer.freedBytes, 1200);
  for (const name of ['evidence', 'now', 'other', 'loose']) assert.equal(existsSync(join(paths[name], 'data.bin')), true, name);
});

test('TC-clean-leftovers-ledger-02 a QA clone with a .git outside the worktree folder passes the guard and goes', async () => {
  const clone = leftover(project, 'qa-clone', 700);
  put(join(clone, '.git', 'HEAD'), 20);
  writeLedger([entry(clone)]);

  const listed = await clean();
  const removed = await clean('--yes');

  assert.deepEqual(listed.ledger.listed, [{ path: clone, kind: 'folder', bytes: 720 }]);
  assert.deepEqual(removed.removed, [clone]);
  assert.equal(existsSync(clone), false);
  assert.deepEqual(ledgerEntries(), []);
});

test('TC-clean-leftovers-ledger-02 an entry whose path is gone is neither listed nor kept and stays in the ledger', async () => {
  const gone = join(TEMP, 'qa-gone');
  writeLedger([entry(gone)]);
  const before = ledgerText();

  const answer = await clean('--yes');

  assert.equal(answer.ok, true);
  assert.equal(answer.ledger, undefined);
  assert.equal(ledgerText(), before);
});

const unreadable = [
  ['is not JSON', () => writeFileSync(ledgerPath(), '[{"path": ')],
  ['holds no array', () => writeFileSync(ledgerPath(), '{"path": "x"}')],
  ['is a folder', () => {
    rmQuiet(ledgerPath());
    mkdirSync(ledgerPath(), { recursive: true });
  }],
];

for (const [name, spoil] of unreadable) {
  test(`TC-clean-leftovers-ledger-04 when the ledger ${name} clean answers as before with ledgerReason naming the file and ok true`, async () => {
    spoil();

    const listed = await clean();
    const removed = await clean('--yes');

    for (const answer of [listed, removed]) {
      assert.equal(answer.ok, true);
      assert.ok(answer.ledgerReason.includes(ledgerPath()), answer.ledgerReason);
      assert.equal(answer.ledger, undefined);
      assert.deepEqual([answer.listed, answer.kept, answer.pending], [[], [], []]);
    }
    assert.deepEqual(removed.removed, []);
    for (const path of Object.values(paths)) assert.equal(existsSync(path), true, path);
  });
}

test('TC-clean-leftovers-ledger-07 with no current session id clean lists and removes nothing of the ledger, says why, and its worktree part answers as before', async () => {
  delete process.env.CLAUDE_CODE_SESSION_ID;
  const task = join(project.repos.wt, 'ops-old');
  put(join(task, 'a.bin'), 30);
  touch(task, HOUR_MS);
  const before = ledgerText();

  const listed = await clean();
  const removed = await clean('--yes');

  for (const answer of [listed, removed]) {
    assert.equal(answer.ok, true);
    assert.equal(answer.ledger, undefined);
    assert.match(answer.ledgerReason, /current session is not known/);
  }
  assert.deepEqual(listed.listed, [{ path: task, kind: 'folder', bytes: 30 }]);
  assert.deepEqual([removed.removed, removed.freedBytes], [[task], 30]);
  for (const path of Object.values(paths)) assert.equal(existsSync(join(path, 'data.bin')), true, path);
  assert.equal(ledgerText(), before);
});

/** Makes the real-path read throw EPERM for `path` alone. */
function realPathFails(path) {
  const read = realpathSync.native;
  const same = (value) => resolve(String(value)).toLowerCase() === resolve(path).toLowerCase();
  mock.method(realpathSync, 'native', (value, ...rest) => {
    if (same(value)) throw Object.assign(new Error(`EPERM: operation not permitted, realpath '${value}'`), { code: 'EPERM' });
    return read(value, ...rest);
  });
}

test('TC-clean-leftovers-ledger-09 an entry of another project whose real path cannot be read leaves the listing as in TC-01 and sets no ledgerReason', async () => {
  realPathFails(paths.other);

  const answer = await clean();

  assert.equal(answer.ok, true);
  assert.equal(answer.ledgerReason, undefined);
  assert.deepEqual(answer.ledger.listed, [{ path: paths.old, kind: 'folder', bytes: 1200 }]);
  assert.deepEqual(answer.ledger.kept, [{ path: paths.evidence, reason: 'kept for the owner' }, { path: paths.loose, reason: 'no session' }]);
});

test('TC-clean-leftovers-ledger-09 the listed entry whose real path cannot be read is kept with the reason and clean --yes removes nothing of the ledger', async () => {
  realPathFails(paths.old);
  const before = ledgerText();

  const listed = await clean();
  const removed = await clean('--yes');

  for (const answer of [listed, removed]) {
    assert.equal(answer.ok, true);
    assert.equal(answer.ledgerReason, undefined);
    assert.deepEqual(answer.ledger.listed, []);
    assert.deepEqual(answer.ledger.kept.find(({ path }) => path === paths.old), { path: paths.old, reason: 'its real path cannot be read: EPERM' });
  }
  assert.deepEqual(removed.removed, []);
  for (const path of Object.values(paths)) assert.equal(existsSync(join(path, 'data.bin')), true, path);
  assert.equal(ledgerText(), before);
});
