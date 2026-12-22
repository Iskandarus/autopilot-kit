import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs';
import { mkdtempSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { applyPlan } from '../../kit/apply.mjs';
import { failureLines } from '../../kit/kit.mjs';
import { writeFiles } from '../config/support.mjs';
import { snapshot } from './support.mjs';

function failingOn(calls) {
  const failing = { ...nodeFs };
  for (const [name, number] of Object.entries(calls)) {
    let count = 0;
    failing[name] = (...args) => {
      count += 1;
      if (count === number) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      return nodeFs[name](...args);
    };
  }
  return failing;
}

const PLAN = {
  writes: [
    { path: 'a/changed.mjs', bytes: Buffer.from('new\n') },
    { path: 'b/c/added.mjs', bytes: Buffer.from('added\n') },
    { path: 'autopilot-kit.lock.json', bytes: Buffer.from('{}\n') },
  ],
  removes: [{ path: 'a/removed.mjs', planned: Buffer.from('gone\n') }, { path: 'keep.md', planned: Buffer.from('keep\n') }],
};

for (const [name, number] of [['writeFileSync', 3], ['unlinkSync', 2]]) {
  test(`a change whose ${name} fails midway puts back every file it touched and removes the folders it made`, () => {
    const root = mkdtempSync(join(TEMP, 'kit-apply-'));
    writeFiles(root, { 'a/changed.mjs': 'old\n', 'a/removed.mjs': 'gone\n', 'keep.md': 'keep\n' });
    const before = snapshot(root);

    assert.throws(() => applyPlan(root, PLAN, mkdtempSync(join(TEMP, 'kit-backups-')), failingOn({ [name]: number })), /disk full/);

    assert.deepEqual(snapshot(root), before);
  });
}

test('a plan that applies writes its files, removes the dropped ones and their emptied folders', () => {
  const root = mkdtempSync(join(TEMP, 'kit-apply-'));
  writeFiles(root, { 'a/changed.mjs': 'old\n', 'r/s/removed.mjs': 'gone\n' });
  const plan = { writes: [{ path: 'a/changed.mjs', bytes: Buffer.from('new\n') }, { path: 'b/added.mjs', bytes: Buffer.from('added\n') }], removes: [{ path: 'r/s/removed.mjs', planned: Buffer.from('gone\n') }] };

  applyPlan(root, plan, mkdtempSync(join(TEMP, 'kit-backups-')));

  assert.deepEqual(Object.keys(snapshot(root)).sort(), ['a/', 'a/changed.mjs', 'b/', 'b/added.mjs']);
  assert.equal(readFileSync(join(root, 'a/changed.mjs'), 'utf8'), 'new\n');
});

test('a removal that names no bytes the plan read removes nothing', () => {
  const root = mkdtempSync(join(TEMP, 'kit-apply-'));
  writeFiles(root, { 'keep.md': 'keep\n' });

  for (const item of ['keep.md', { path: 'keep.md' }]) assert.throws(() => applyPlan(root, { writes: [], removes: [item] }, mkdtempSync(join(TEMP, 'kit-backups-'))));

  assert.equal(readFileSync(join(root, 'keep.md'), 'utf8'), 'keep\n');
});

test('a change whose mkdirSync fails after making part of the folders removes the part it made', () => {
  const root = mkdtempSync(join(TEMP, 'kit-apply-'));
  writeFiles(root, { 'keep.md': 'keep\n' });
  const before = snapshot(root);
  const halfMaking = {
    ...nodeFs,
    mkdirSync(folder, options) {
      nodeFs.mkdirSync(dirname(folder), options);
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    },
  };

  assert.throws(() => applyPlan(root, { writes: [{ path: 'b/c/added.mjs', bytes: Buffer.from('added\n') }], removes: [] }, mkdtempSync(join(TEMP, 'kit-backups-')), halfMaking), /disk full/);

  assert.deepEqual(snapshot(root), before);
});

test('a change whose undo step fails names that step, and the kit does not say it changed nothing', () => {
  const root = mkdtempSync(join(TEMP, 'kit-apply-'));
  writeFiles(root, { 'a/changed.mjs': 'old\n', 'a/removed.mjs': 'gone\n', 'keep.md': 'keep\n' });
  let failure;

  try {
    applyPlan(root, PLAN, mkdtempSync(join(TEMP, 'kit-backups-')), failingOn({ writeFileSync: 3, copyFileSync: 2 }));
  } catch (error) {
    failure = error;
  }

  assert.match(failure.message, /disk full/);
  assert.deepEqual(failure.failed, ['put back a/changed.mjs (ENOSPC)']);
  const lines = failureLines('update', failure).join('\n');
  assert.doesNotMatch(lines, /changed nothing/);
  assert.match(lines, /update failed and could not put everything back: disk full/);
  assert.match(lines, /^- could not put back a\/changed\.mjs \(ENOSPC\)$/m);
  assert.deepEqual(Object.keys(snapshot(root)).sort(), ['a/', 'a/changed.mjs', 'a/removed.mjs', 'keep.md']);
});
