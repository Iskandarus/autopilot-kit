import { TEMP } from '../../support/temp.mjs';
import { existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { put, snapshot } from '../support.mjs';
import { entry, exampleProject, ledgerText, writeLedger } from './support.mjs';

let project;

beforeEach(() => {
  const base = join(TEMP, 'projects');
  project = exampleProject(undefined, { base, name: 'this' });
  project.made.push(base);
});

afterEach(() => project.restore());

test('TC-clean-leftovers-ledger-06 a path inside a repository beside the main folder, written directly or through a junction, is kept and nothing is removed', async () => {
  const other = join(TEMP, 'projects', 'other');
  put(join(other, '.git', 'HEAD'), 20);
  put(join(other, 'build', 'app.bin'), 400);
  const way = join(TEMP, 'lnk');
  symlinkSync(other, way, process.platform === 'win32' ? 'junction' : 'dir');
  project.made.unshift(way);
  const paths = [join(other, 'build'), join(way, 'build')];
  writeLedger(paths.map((path) => entry(path)));
  const ledger = ledgerText();
  const before = snapshot(other);
  const calls = [];
  const context = { root: project.repos.root, now: Date.now(), remove: (path) => calls.push(path) };

  const listed = await steps.clean(context, []);
  const removed = await steps.clean(context, ['--yes']);

  for (const answer of [listed, removed]) {
    assert.equal(answer.ok, true);
    assert.deepEqual(answer.ledger.listed, []);
    assert.deepEqual(answer.ledger.kept, paths.map((path) => ({ path, reason: 'inside another repository' })));
  }
  assert.deepEqual([calls, removed.removed], [[], []]);
  assert.equal(existsSync(join(other, 'build', 'app.bin')), true);
  assert.equal(snapshot(other), before);
  assert.equal(ledgerText(), ledger);
});
