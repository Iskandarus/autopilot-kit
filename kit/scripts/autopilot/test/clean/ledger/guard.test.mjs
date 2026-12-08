import { TEMP } from '../../support/temp.mjs';
import { HOME } from '../../support/sandbox.mjs';
import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { dirname, join, parse } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { applyPlan } from '../../../parallel/clean/apply.mjs';
import { scanLedger } from '../../../parallel/clean/ledger/scan.mjs';
import { scan } from '../../../parallel/clean/worktree/scan.mjs';
import { steps } from '../../../skill.mjs';
import { HOUR_MS, addWorktree, put, rmQuiet, snapshot, touch } from '../support.mjs';
import { entry, exampleProject, ledgerText, leftover, localShare, realPathIs, writeLedger } from './support.mjs';

let project;
let repos;

beforeEach(() => {
  project = exampleProject();
  repos = project.repos;
});

afterEach(() => {
  mock.restoreAll();
  project.restore();
});

const LINK_TYPE = process.platform === 'win32' ? 'junction' : 'dir';

function link(name, target) {
  const path = join(TEMP, name);
  symlinkSync(target, path, LINK_TYPE);
  project.made.push(path);
  return path;
}

const sibling = () => {
  const path = join(repos.base, 'other-project');
  put(join(path, '.git', 'HEAD'), 20);
  put(join(path, 'lib', 'main.dart'), 30);
  return path;
};

const examples = [
  ['the main folder', () => repos.root, /main folder/],
  ['a folder that holds it', () => dirname(repos.base), /main folder/],
  ['a registered worktree', () => addWorktree(repos, 'flutter-live', '-b', 'flutter/live'), /registered worktree/],
  ['the parent of the main folder', () => repos.base, /main folder/],
  ['a sibling of the main folder with a .git', sibling, /project beside the main folder/],
  ['a junction or symlink', () => link('qa-link', leftover(project, 'qa-target', 50)), /junction or symlink/],
  ['the home folder', () => HOME, /home folder/],
  ['the folder of AUTOPILOT_RESOURCES_DIR', () => process.env.AUTOPILOT_RESOURCES_DIR, /resources folder/],
  ['a relative path', () => 'qa-relative', /relative/],
  ['a folder reached through a junction that leads to the main folder', () => join(link('qa-way', repos.base), 'main'), /main folder/],
  ['the root of the drive', () => parse(TEMP).root, /root of a drive/],
  ['a folder right inside the home folder', () => join(HOME, '.claude'), /home folder/],
  ['the worktree folder', () => repos.wt, /worktree folder/],
  ['a path that is not plain', () => `${leftover(project, 'qa-plain', 10)}/../qa-plain`, /not plain/],
];

const WINDOWS = process.platform === 'win32';

/** The main folder spelled through the share `prefix` of its own drive, as in `\\localhost\c$\...`. */
const onShare = (prefix) => () => `${prefix}${repos.root[0].toLowerCase()}$${repos.root.slice(2)}`;

for (const prefix of ['\\\\localhost\\', '\\\\127.0.0.1\\', '\\\\?\\UNC\\localhost\\']) {
  examples.push([`on Windows the share path ${prefix}c$ naming the main folder`, onShare(prefix), /^on a share$/, { skip: !WINDOWS }]);
}
examples.push(['the main folder written with the long-path prefix', () => `\\\\?\\${repos.root}`, /main folder/, { skip: !WINDOWS }]);

function mappedToMain() {
  const path = leftover(project, 'qa-mapped');
  realPathIs(path, localShare(repos.root));
  return path;
}

examples.push(['on Windows a drive-letter path whose real path is the main folder on a share', mappedToMain, /^on a share$/, { skip: !WINDOWS }]);

const recorder = () => {
  const calls = [];
  const remove = (path) => calls.push(path);
  return { calls, remove };
};

for (const [name, pathOf, reason, options = {}] of examples) {
  test(`TC-clean-leftovers-ledger-03 a gone session's entry of ${name} is kept with a reason by clean and clean --yes and nothing is removed`, options, async () => {
    const path = pathOf();
    writeLedger([entry(path)]);
    const ledger = ledgerText();
    const before = [repos.root, repos.base].map(snapshot);
    const removing = recorder();
    const context = { root: repos.root, now: Date.now(), remove: removing.remove };

    const listed = await steps.clean(context, []);
    const removed = await steps.clean(context, ['--yes']);

    for (const answer of [listed, removed]) {
      assert.equal(answer.ok, true);
      assert.deepEqual(answer.ledger.listed, []);
      assert.equal(answer.ledger.kept.length, 1);
      assert.equal(answer.ledger.kept[0].path, path);
      assert.match(answer.ledger.kept[0].reason, reason);
    }
    assert.deepEqual(removing.calls, []);
    assert.deepEqual(removed.removed, []);
    assert.equal(ledgerText(), ledger);
    assert.deepEqual([repos.root, repos.base].map(snapshot), before);
  });
}

test('TC-clean-leftovers-ledger-03 a listed path that turns into a junction before --yes is refused and nothing at all is removed', () => {
  const old = leftover(project, 'qa-old', 1200);
  put(join(repos.wt, 'ops-old', 'a.bin'), 10);
  touch(join(repos.wt, 'ops-old'), HOUR_MS);
  writeLedger([entry(old)]);
  const found = scan({ root: repos.root });
  const ledger = scanLedger({ root: repos.root }, found.layout);
  assert.deepEqual(ledger.listed.map(({ path }) => path), [old]);
  rmQuiet(old);
  mkdirSync(join(TEMP, 'qa-elsewhere'), { recursive: true });
  project.made.push(join(TEMP, 'qa-elsewhere'));
  symlinkSync(join(TEMP, 'qa-elsewhere'), old, LINK_TYPE);
  const removing = recorder();

  const answer = applyPlan(found.listed, found.layout, removing.remove, ledger);

  assert.equal(answer.ok, false);
  assert.deepEqual(answer.refused.map(({ path }) => path), [old]);
  assert.match(answer.refused[0].reason, /junction or symlink/);
  assert.deepEqual([removing.calls, answer.removed], [[], []]);
  assert.equal(existsSync(join(repos.wt, 'ops-old', 'a.bin')), true);
});
