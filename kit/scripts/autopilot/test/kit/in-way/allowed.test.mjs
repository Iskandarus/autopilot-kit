import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs';
import { appendFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runKit } from '../../../kit/kit.mjs';
import { sandboxConfig, writeFiles } from '../../config/support.mjs';
import { KIT_V1, KIT_V2, PROJECT_FILES, commitAll, hashes, kit, kitSource, lockOf, porcelain, read, run, sampleProject, tagCrafted } from '../support.mjs';
import { GATES, HEADER, NEXT, OLD, SKILL, WAYS, alreadyThereCause, covered, documentOf, edit, editedCause, installedProject, linesOf, removedCause, runUnchanged } from './fixture.mjs';

const source = kitSource();
const CONFIG = 'autopilot.config.json';

const REPLACED = [
  { path: OLD, kind: 'edited', outcome: 'removed', because: 'allowed', shippedIn: null },
  { path: GATES, kind: 'edited', outcome: 'replaced', because: 'allowed', shippedIn: null },
  { path: NEXT, kind: 'already-there', outcome: 'replaced', because: 'allowed', shippedIn: null },
  { path: SKILL, kind: 'removed', outcome: 'put-back', because: 'allowed', shippedIn: null },
];

const SUMMARY = [
  'updated v1 -> v2: 1 changed, 1 added, 1 removed',
  `changed ${GATES}`,
  `added ${NEXT}`,
  `removed ${OLD}`,
  `removed ${OLD} (edited in the project)`,
  `replaced ${GATES} (edited in the project)`,
  `replaced ${NEXT} (already in the project)`,
  `put back ${SKILL} (removed in the project)`,
];

function projectWithFilesInTheWay() {
  const root = installedProject(source);
  edit(root, GATES);
  edit(root, OLD);
  writeFiles(root, { [NEXT]: 'export const next = "own";\n' });
  commitAll(root, 'edit the kit in the project');
  rmSync(join(root, SKILL));
  return root;
}

function assertKitAt(root, files, tag) {
  for (const [path, text] of Object.entries(files)) assert.equal(read(root, path), text, path);
  assert.deepEqual(lockOf(root), { source: source.url, tag, commit: source.commits[tag], files: hashes(files) });
  for (const [path, text] of Object.entries(PROJECT_FILES)) assert.equal(read(root, path), text, path);
}

test('TC-update-replaces-allowed-03 an update refuses over the files in its way, and once allowed replaces, puts back and removes them and names each', () => {
  const root = projectWithFilesInTheWay();

  const refused = runUnchanged(root, ['update', '--ref', 'v2']);

  assert.equal(refused.code, 1);
  assert.deepEqual(linesOf(refused.stderr), [HEADER, ...[editedCause(OLD), editedCause(GATES), removedCause(SKILL), alreadyThereCause(NEXT)].map((cause) => `- ${cause}`), WAYS]);

  const allowed = kit(root, 'update', '--ref', 'v2', '--allow-replace');

  assert.equal(allowed.code, 0, allowed.stderr);
  assertKitAt(root, KIT_V2, 'v2');
  assert.equal(existsSync(join(root, OLD)), false);
  assert.deepEqual(linesOf(allowed.stdout), SUMMARY);
});

test('an allowed update under --json answers updated with every file it replaced and the lines of the text', () => {
  const root = projectWithFilesInTheWay();

  const allowed = kit(root, 'update', '--allow-replace', '--ref', 'v2', '--json');

  assert.equal(allowed.code, 0, allowed.stderr);
  assert.deepEqual(documentOf(allowed), { format: 1, result: 'updated', from: 'v1', to: 'v2', canReplace: false, inTheWay: [], replaced: REPLACED, reasons: [], notCompared: null, lines: SUMMARY });
  assertKitAt(root, KIT_V2, 'v2');
});

test('an allowed update to the tag already installed puts the edited and the removed kit files back', () => {
  const root = installedProject(source);
  edit(root, GATES);
  commitAll(root, 'edit a kit file');
  rmSync(join(root, SKILL));

  const refused = runUnchanged(root, ['update', '--ref', 'v1', '--json']);
  const allowed = kit(root, 'update', '--ref', 'v1', '--allow-replace');

  assert.deepEqual(documentOf(refused).inTheWay, [covered(GATES, 'edited', 'replaced'), covered(SKILL, 'removed', 'put-back')]);
  assert.equal(documentOf(refused).canReplace, true);
  assert.equal(allowed.code, 0, allowed.stderr);
  assertKitAt(root, KIT_V1, 'v1');
  assert.deepEqual(linesOf(allowed.stdout), ['already at v1', `replaced ${GATES} (edited in the project)`, `put back ${SKILL} (removed in the project)`]);
  assert.deepEqual(porcelain(root), [` M ${GATES}`]);
});

const MOVED = 'the tag moving does not hold scripts/autopilot/gates.mjs as autopilot-kit.lock.json names it';

const lost = [
  { name: 'the tag moved', lose: (moveTag) => moveTag('export const gates = 4;\n'), cause: MOVED },
  { name: 'the tag is gone', lose: () => run(['update-ref', '-d', 'refs/tags/moving'], source.bare), cause: `the tag moving does not exist in ${source.url}` },
];

for (const { name, lose, cause } of lost) {
  test(`at the tag already installed the permission is not offered when the source cannot supply the files: ${name}`, () => {
    const moveTag = (text) => tagCrafted(source.bare, 'moving', [{ path: GATES, text }]);
    moveTag('export const gates = 3;\n');
    const root = installedProject(source, {}, 'moving');
    lose(moveTag);
    rmSync(join(root, GATES));
    const update = ['update', '--ref', 'moving'];

    const text = runUnchanged(root, update);
    const asked = documentOf(runUnchanged(root, [...update, '--json']));
    const allowed = runUnchanged(root, [...update, '--allow-replace', '--json']);

    assert.deepEqual(linesOf(text.stderr), [HEADER, `- ${removedCause(GATES)}`, WAYS]);
    assert.deepEqual([asked.canReplace, asked.inTheWay, asked.reasons], [false, [covered(GATES, 'removed', 'put-back')], [removedCause(GATES), cause]]);
    assert.equal(allowed.code, 1);
    assert.deepEqual(linesOf(allowed.stderr), [HEADER, `- ${cause}`]);
    assert.deepEqual([documentOf(allowed).canReplace, documentOf(allowed).inTheWay], [false, asked.inTheWay]);
  });
}

test('at the tag already installed a removed kit file git ignores is refused and not put back', () => {
  const root = installedProject(source);
  appendFileSync(join(root, '.gitignore'), `${SKILL}\n`);
  run(['rm', '-q', '--cached', SKILL], root);
  commitAll(root, 'ignore a kit file');
  rmSync(join(root, SKILL));
  const cause = `${SKILL} of the kit is ignored by git in the project (.gitignore:2:${SKILL}): the project's .gitignore must keep it`;
  const update = ['update', '--ref', 'v1'];

  const text = runUnchanged(root, update);
  const asked = documentOf(runUnchanged(root, [...update, '--json']));
  const allowed = runUnchanged(root, [...update, '--allow-replace']);

  assert.deepEqual(linesOf(text.stderr), [HEADER, `- ${removedCause(SKILL)}`, WAYS]);
  assert.deepEqual([asked.canReplace, asked.reasons], [false, [removedCause(SKILL), cause]]);
  assert.equal(allowed.code, 1);
  assert.deepEqual(linesOf(allowed.stderr), [HEADER, `- ${cause}`]);
});

const answered = [
  { name: 'an update that went through', args: ['update', '--ref', 'v2', '--json'], code: 0, result: 'updated', lockedAt: 'v2' },
  { name: 'a refused update', args: ['update', '--ref', 'v3', '--json'], code: 1, result: 'refused', lockedAt: 'v1' },
];

for (const { name, args, code, result, lockedAt } of answered) {
  test(`${name} keeps its answer when its temp folder cannot be removed, and stderr names the folder`, () => {
    const root = installedProject(source);
    const left = [];
    const rmSyncBusy = (folder) => {
      left.push(folder);
      throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    };

    const answer = runKit(args, root, { fs: { ...nodeFs, rmSync: rmSyncBusy } });
    for (const folder of left) rmSync(folder, { recursive: true });

    assert.equal(answer.code, code);
    assert.equal(JSON.parse(answer.out[0]).result, result);
    assert.equal(lockOf(root).tag, lockedAt);
    assert.equal(left.length, 1);
    assert.equal(answer.err.at(-1), `the temp folder ${left[0]} could not be removed (EBUSY): remove it by hand`);
  });
}

const dropped = [
  { name: 'edited and committed', arrange: (root) => edit(root, OLD), entry: covered(OLD, 'edited', 'removed') },
  { name: 'deleted', arrange: (root) => rmSync(join(root, OLD)), entry: covered(OLD, 'removed', 'none') },
];

for (const { name, arrange, entry } of dropped) {
  test(`a kit file the new tag drops is gone after an allowed update: ${name}`, () => {
    const root = installedProject(source);
    arrange(root);
    commitAll(root, 'change a kit file the next tag drops');

    const answer = documentOf(runUnchanged(root, ['update', '--ref', 'v2', '--json']));
    const allowed = kit(root, 'update', '--ref', 'v2', '--allow-replace');

    assert.deepEqual(answer.inTheWay, [entry]);
    assert.equal(answer.canReplace, true);
    assert.equal(allowed.code, 0, allowed.stderr);
    assertKitAt(root, KIT_V2, 'v2');
    assert.equal(existsSync(join(root, OLD)), false);
  });
}

function projectOwningTheDroppedFile() {
  const root = installedProject(source);
  writeFiles(root, { [CONFIG]: `${JSON.stringify({ ...sandboxConfig(), worktrees: { folder: '../sandbox-wt', copy: [OLD] } }, null, 2)}\n` });
  commitAll(root, 'take a kit file over');
  return root;
}

test('a locked file the project now owns and the new tag drops is left to the project', () => {
  const root = projectOwningTheDroppedFile();

  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(update.code, 0, update.stderr);
  assert.equal(read(root, OLD), KIT_V1[OLD]);
  assert.deepEqual(lockOf(root).files, hashes(KIT_V2));
  assert.ok(linesOf(update.stdout).includes(`left to the project ${OLD}`), update.stdout);
});

test('a locked file the project now owns, edited there and not committed, keeps its bytes under an allowed update that drops it', () => {
  const root = projectOwningTheDroppedFile();
  edit(root, OLD);
  const bytes = read(root, OLD);

  const answer = documentOf(runUnchanged(root, ['update', '--ref', 'v2', '--json']));
  const allowed = kit(root, 'update', '--ref', 'v2', '--allow-replace', '--json');

  assert.deepEqual(answer.inTheWay, [covered(OLD, 'edited', 'none')]);
  assert.equal(allowed.code, 0, allowed.stderr);
  assert.deepEqual(documentOf(allowed).replaced, []);
  assert.equal(read(root, OLD), bytes);
});

for (const option of ['--json', '--allow-replace']) {
  test(`install takes no ${option}: it exits 2 and writes nothing`, () => {
    const root = sampleProject();

    const result = runUnchanged(root, ['install', '--from', source.url, '--ref', 'v1', option]);

    assert.equal(result.code, 2);
    assert.equal(result.stdout, '');
    assert.equal(linesOf(result.stderr)[0], `kit: ${option} is an option of update only`);
  });
}

test('an option with no value is not taken for the value of the option before it', () => {
  const root = installedProject(source);

  const result = runUnchanged(root, ['update', '--ref', '--allow-replace']);

  assert.equal(result.code, 2);
  assert.equal(linesOf(result.stderr)[0], 'kit: unknown or empty option --ref');
});
