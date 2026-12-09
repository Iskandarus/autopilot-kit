import '../../../support/temp.mjs';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { steps } from '../../../../skill.mjs';
import { put } from '../../support.mjs';
import { entry, exampleProject, ledgerEntries, ledgerText, leftover, writeLedger } from '../support.mjs';

const NOW_MS = Date.parse('2026-12-09T08:00:00.000Z');
const AT = '2026-12-09T08:00:00.000Z';
const LIVE = 4242;

let project;

beforeEach(() => {
  project = exampleProject();
});

afterEach(() => {
  mock.restoreAll();
  project.restore();
});

const busy = (path) => Object.assign(new Error(`resource busy or locked, rmdir '${path}'`), { code: 'EBUSY' });
const asWritten = (entries) => JSON.stringify(entries, null, 2);
const refusedAs = (written, reason) => ({ ...written, state: 'refused', refusal: { reason, at: AT, by: 'clean' }, refusedAt: AT, attempts: 1 });
const fresh = (path) => entry(path, { state: 'in use', pid: LIVE, holder: 'example-9', session: 'sess-other', since: '2026-12-09T07:59:00.000Z' });

/** Puts `replacement` in the ledger where the entry of its path is, as `leftovers add` does. */
const replaceEntry = (replacement) => writeLedger(ledgerEntries().map((written) => (written.path === replacement.path ? replacement : written)));

/** A context whose removal of a path in `hooks` runs that hook instead of `rmSync`. */
const contextWith = (hooks = new Map()) => ({
  root: project.repos.root,
  now: NOW_MS,
  alive: (pid) => pid === LIVE,
  remove: (path, options) => (hooks.has(path) ? hooks.get(path)(path, options) : rmSync(path, options)),
});

const clean = (context) => steps.clean(context, ['--yes']);

test('TC-clean-ledger-states-08 an in-use entry another session writes for a path whose removal then fails stays exactly as written', async () => {
  const x = leftover(project, 'qa-locked', 400);
  writeLedger([entry(x, { state: 'left' })]);
  const added = fresh(x);
  const failing = (path) => {
    replaceEntry(added);
    throw busy(path);
  };

  const answer = await clean(contextWith(new Map([[x, failing]])));

  assert.equal(answer.ok, false);
  assert.ok(answer.failed.some((item) => item.path === x), JSON.stringify(answer.failed));
  assert.equal(answer.ledger.refused, undefined);
  assert.equal(existsSync(join(x, 'data.bin')), true);
  assert.equal(ledgerText(), asWritten([added]));
});

test('TC-clean-ledger-states-09 an entry another session adds again for a path clean removed stays exactly as written', async () => {
  const x = leftover(project, 'qa-old', 400);
  writeLedger([entry(x, { state: 'left' })]);
  const added = fresh(x);
  const removing = (path, options) => {
    rmSync(path, options);
    replaceEntry(added);
  };

  const answer = await clean(contextWith(new Map([[x, removing]])));

  assert.equal(answer.ok, true);
  assert.ok(answer.removed.includes(x));
  assert.equal(existsSync(x), false);
  assert.equal(ledgerText(), asWritten([added]));
});

/** X holds A and B, all three left by an earlier session and listed; the removal of X takes A, then `after` runs and it throws EBUSY. */
function partlyRemoved(after = () => {}) {
  const x = leftover(project, 'qa-outer', 400);
  const a = join(x, 'a');
  const b = join(x, 'b');
  put(join(a, 'data.bin'), 50);
  put(join(b, 'data.bin'), 70);
  const entries = { x: entry(x, { state: 'left' }), a: entry(a, { state: 'left' }), b: entry(b, { state: 'left' }) };
  writeLedger([entries.x, entries.a, entries.b]);
  const failing = (path) => {
    rmSync(a, { recursive: true, force: true });
    after({ a, b });
    throw busy(path);
  };
  return { x, a, b, entries, context: contextWith(new Map([[x, failing]])), reason: `EBUSY: resource busy or locked, rmdir '${x}'` };
}

test('TC-clean-ledger-states-10 a failed outer removal drops the entries of its inner paths that are gone, keeps those still on disk, and the next clean retries it', async () => {
  const { x, a, b, entries, context, reason } = partlyRemoved();

  const failed = await clean(context);

  assert.deepEqual(failed.ledger.listed.map(({ path }) => path), [x]);
  assert.deepEqual(failed.ledger.refused, [{ path: x, reason }]);
  assert.equal(existsSync(a), false);
  assert.equal(existsSync(join(b, 'data.bin')), true);
  assert.equal(ledgerText(), asWritten([refusedAs(entries.x, reason), entries.b]));

  const retried = await clean(contextWith());

  assert.deepEqual(retried.ledger.listed.map(({ path }) => path), [x]);
  assert.equal(retried.ok, true);
  assert.equal(existsSync(x), false);
  assert.deepEqual(ledgerEntries(), []);
});

test('TC-clean-ledger-states-11 a failed outer removal leaves an entry another session writes for a gone inner path exactly as written', async () => {
  let added;
  const { entries, context, reason } = partlyRemoved(({ a }) => {
    added = fresh(a);
    replaceEntry(added);
  });

  await clean(context);

  assert.equal(ledgerText(), asWritten([refusedAs(entries.x, reason), added, entries.b]));
});
