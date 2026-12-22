import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeFiles } from '../../config/support.mjs';
import { MANIFEST_V1, commitAll, kit, kitSource, tagCrafted } from '../support.mjs';
import { GATES, HEADER, NEXT, SKILL, WAYS, alreadyThereCause, blocked, covered, documentOf, edit, editedCause, installedProject, linesOf, ownedCause, removedCause, runUnchanged } from './fixture.mjs';

const source = kitSource();
const AGENT = '.claude/agents/backend.md';
const CONFIG = 'autopilot.config.json';

const COVERED = [covered(GATES, 'edited', 'replaced'), covered(NEXT, 'already-there', 'replaced'), covered(SKILL, 'removed', 'put-back')];

const targets = [
  {
    ref: 'v3',
    canReplace: false,
    inTheWay: [blocked(AGENT, 'project-owned', 'project-owned'), blocked(CONFIG, 'project-owned', 'project-owned'), ...COVERED],
    reasons: [ownedCause(AGENT), ownedCause(CONFIG), editedCause(GATES), removedCause(SKILL), alreadyThereCause(AGENT), alreadyThereCause(CONFIG), alreadyThereCause(NEXT)],
  },
  { ref: 'v2', canReplace: true, inTheWay: COVERED, reasons: [editedCause(GATES), removedCause(SKILL), alreadyThereCause(NEXT)] },
];

for (const { ref, canReplace, inTheWay, reasons } of targets) {
  test(`TC-update-replaces-allowed-01 a refused update to ${ref} lists the files in the way as JSON and prints the same text with and without it`, () => {
    const root = installedProject(source);
    edit(root, GATES);
    writeFiles(root, { [NEXT]: 'export const next = "own";\n' });
    commitAll(root, 'edit the kit in the project');
    rmSync(join(root, SKILL));

    const asJson = runUnchanged(root, ['update', '--ref', ref, '--json']);
    const asText = runUnchanged(root, ['update', '--ref', ref]);

    assert.equal(asJson.code, 1);
    assert.equal(asText.code, 1);
    assert.deepEqual(documentOf(asJson), { format: 1, result: 'refused', from: 'v1', to: ref, canReplace, inTheWay, replaced: [], reasons, notCompared: null, lines: [] });
    assert.deepEqual(linesOf(asText.stderr), [HEADER, ...reasons.map((reason) => `- ${reason}`), WAYS]);
    assert.equal(asJson.stderr, asText.stderr);
    assert.equal(asText.stdout, '');
  });
}

test('a refusal over a cause that is no file in the way is JSON too, and offers no replacement', () => {
  const root = installedProject(source);

  const result = runUnchanged(root, ['update', '--ref', 'v9', '--json', '--allow-replace']);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result), { format: 1, result: 'refused', from: 'v1', to: 'v9', canReplace: false, inTheWay: [], replaced: [], reasons: [`the tag v9 does not exist in ${source.url}`], notCompared: null, lines: [] });
});

test('an ignored kit file beside an edited one makes the refusal one the permission cannot lift', () => {
  const root = installedProject(source);
  edit(root, GATES);
  writeFileSync(join(root, '.gitignore'), '.autopilot/\nscripts/autopilot/run/\n');
  commitAll(root, 'edit a kit file and ignore a folder of the kit');

  const answer = documentOf(runUnchanged(root, ['update', '--ref', 'v2', '--json']));
  const allowed = runUnchanged(root, ['update', '--ref', 'v2', '--allow-replace']);

  assert.deepEqual(answer.inTheWay, [covered(GATES, 'edited', 'replaced')]);
  assert.equal(answer.canReplace, false);
  assert.equal(allowed.code, 1);
  assert.deepEqual(linesOf(allowed.stderr), [HEADER, `- ${NEXT} of the kit is ignored by git in the project (.gitignore:2:scripts/autopilot/run/): the project's .gitignore must keep it`]);
});

test('a new kit file behind a symlink is found with the plan, so the user is not asked for a replacement that would be refused', () => {
  const root = installedProject(source);
  edit(root, GATES);
  commitAll(root, 'edit a kit file');
  const outside = join(root, '..', 'outside');
  mkdirSync(outside);
  symlinkSync(outside, join(root, 'scripts/autopilot/run'), 'junction');

  const answer = documentOf(runUnchanged(root, ['update', '--ref', 'v2', '--json']));

  assert.deepEqual(answer.inTheWay, [covered(GATES, 'edited', 'replaced')]);
  assert.equal(answer.canReplace, false);
  assert.deepEqual(answer.reasons, [editedCause(GATES), `${NEXT} lies behind the symlink scripts/autopilot/run in the project`]);
});

test('a new kit file whose folder is a file of the project is in the way as not a file', () => {
  const root = installedProject(source);
  writeFiles(root, { 'scripts/autopilot/run': 'a file, not a folder\n' });
  commitAll(root, 'a file where the kit has a folder');

  const result = runUnchanged(root, ['update', '--ref', 'v2', '--json']);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(NEXT, 'already-there', 'not-a-file')]);
  assert.deepEqual(linesOf(result.stderr), [HEADER, `- ${NEXT} is a folder or lies under a file in the project`]);
});

test('an update with nothing in the way is carried out under --json, and a second one answers already', () => {
  tagCrafted(source.bare, 'v1-gates', [{ path: 'autopilot-kit.json', text: JSON.stringify(MANIFEST_V1) }, { path: GATES, text: 'export const gates = 7;\n' }]);
  const root = installedProject(source);
  const lines = ['updated v1 -> v1-gates: 1 changed, 0 added, 0 removed', `changed ${GATES}`];
  const answer = { format: 1, from: 'v1', to: 'v1-gates', canReplace: false, inTheWay: [], replaced: [], reasons: [], notCompared: null };
  const run = () => documentOf(kit(root, 'update', '--ref', 'v1-gates', '--json'));

  assert.deepEqual(run(), { ...answer, result: 'updated', lines });
  assert.deepEqual(run(), { ...answer, result: 'already', from: 'v1-gates', lines: ['already at v1-gates'] });
});
