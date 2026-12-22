import '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeFiles } from '../../../config/support.mjs';
import { KIT_V1, KIT_V2, MANIFEST_V1, SEEDS, commitAll, kit, kitSource, lockOf, read, run, sha256, tagCrafted } from '../../support.mjs';
import { GATES, HEADER, NEXT, OLD, SKILL, WAYS, covered, documentOf, edit, editedCause, installedProject, linesOf, removedCause, runUnchanged } from '../fixture.mjs';

const source = kitSource();
const V6 = { [GATES]: 'export const gates = 6;\n', [NEXT]: 'export const next = 6;\n' };
const SEED = 'docs/workflow/test-cases.md';

tagCrafted(source.bare, 'v6', Object.entries(V6).map(([path, text]) => ({ path, text })));

const withCrlf = (text) => text.replaceAll('\n', '\r\n');

const shipped = [
  { name: "v1's text, committed", at: 'v2', path: GATES, text: KIT_V1[GATES], committed: true, by: 'v1' },
  { name: "v1's text with CRLF", at: 'v2', path: GATES, text: withCrlf(KIT_V1[GATES]), committed: true, by: 'v1' },
  { name: "v1's text, not committed", at: 'v2', path: GATES, text: KIT_V1[GATES], committed: false, by: 'v1' },
  { name: 'a file of the project with the text of v2 to v5', at: 'v1', path: NEXT, text: KIT_V2[NEXT], committed: true, by: 'v5' },
];

for (const { name, at, path, text, committed, by } of shipped) {
  test(`TC-update-replaces-shipped-01 an update replaces with no option a file a tag shipped, and names the file and the tag: ${name}`, () => {
    const root = installedProject(source, {}, at);
    writeFiles(root, { [path]: text });
    if (committed) commitAll(root, 'an older text of the kit');

    const update = kit(root, 'update', '--ref', 'v6');

    assert.equal(update.code, 0, update.stderr);
    assert.equal(read(root, path), V6[path]);
    assert.equal(lockOf(root).tag, 'v6');
    assert.equal(lockOf(root).files[path], sha256(V6[path]));
    assert.ok(linesOf(update.stdout).includes(`replaced ${path} (equals what ${by} shipped)`), update.stdout);
  });
}

test('TC-update-replaces-shipped-01 a text the kit shipped at another path refuses an update as an edit', () => {
  const root = installedProject(source, {}, 'v2');
  writeFiles(root, { [GATES]: KIT_V1[SKILL] });
  commitAll(root, 'the text of another kit file');

  const update = runUnchanged(root, ['update', '--ref', 'v6']);

  assert.equal(update.code, 1);
  assert.deepEqual(linesOf(update.stderr), [HEADER, `- ${editedCause(GATES)}`, WAYS]);
  assert.equal(update.stdout, '');
});

test('a file a tag shipped is named under --json with the tag, and is not listed beside the files the user is asked about', () => {
  const root = installedProject(source, {}, 'v2');
  writeFiles(root, { [GATES]: KIT_V1[GATES] });
  edit(root, SKILL);
  commitAll(root, 'an older kit file and an edited one');

  const refused = runUnchanged(root, ['update', '--ref', 'v6', '--json']);
  const allowed = kit(root, 'update', '--ref', 'v6', '--json', '--allow-replace');

  assert.equal(refused.code, 1);
  const answer = documentOf(refused);
  assert.deepEqual([answer.inTheWay, answer.canReplace, answer.reasons, answer.notCompared], [[covered(SKILL, 'edited', 'replaced')], true, [editedCause(SKILL)], null]);
  assert.equal(allowed.code, 0, allowed.stderr);
  assert.deepEqual(documentOf(allowed).replaced, [
    { path: GATES, kind: 'edited', outcome: 'replaced', because: 'shipped', shippedIn: 'v1' },
    { path: SKILL, kind: 'edited', outcome: 'replaced', because: 'allowed', shippedIn: null },
  ]);
});

test('an uncommitted edit no tag shipped refuses an allowed update beside a file one shipped, which stays too', () => {
  const root = installedProject(source, {}, 'v2');
  writeFiles(root, { [GATES]: KIT_V1[GATES] });
  edit(root, SKILL);

  const refused = documentOf(runUnchanged(root, ['update', '--ref', 'v6', '--json', '--allow-replace']));

  assert.deepEqual(refused.inTheWay, [{ path: SKILL, kind: 'edited', blockedBy: 'uncommitted', outcome: null }]);
});

test('at the tag already installed a file an older tag shipped is brought back with no option', () => {
  const root = installedProject(source, {}, 'v2');
  writeFiles(root, { [GATES]: KIT_V1[GATES] });

  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(update.code, 0, update.stderr);
  assert.equal(read(root, GATES), KIT_V2[GATES]);
  assert.deepEqual(linesOf(update.stdout), ['already at v2', `replaced ${GATES} (equals what v1 shipped)`]);
  run(['diff', '--exit-code'], root);
});

test('at the tag already installed a removed file still needs the permission, and the file a tag shipped beside it stays', () => {
  const root = installedProject(source, {}, 'v2');
  writeFiles(root, { [GATES]: KIT_V1[GATES] });
  rmSync(join(root, SKILL));

  const update = runUnchanged(root, ['update', '--ref', 'v2']);

  assert.equal(update.code, 1);
  assert.deepEqual(linesOf(update.stderr), [HEADER, `- ${removedCause(SKILL)}`, WAYS]);
});

test('a file with an older text of the kit that the new tag drops is removed with no option', () => {
  tagCrafted(source.bare, 'v0.1', [{ path: OLD, text: 'export const old = 0;\n' }]);
  const root = installedProject(source);
  writeFiles(root, { [OLD]: 'export const old = 0;\n' });

  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(update.code, 0, update.stderr);
  assert.equal(existsSync(join(root, OLD)), false);
  assert.ok(linesOf(update.stdout).includes(`removed ${OLD} (equals what v0.1 shipped)`), update.stdout);
});

const crafted = (tag, manifest, path, text) => tagCrafted(source.bare, tag, [{ path: 'autopilot-kit.json', text: manifest }, { path, text }]);

const notShipped = [
  { name: 'a seed of an older tag', path: SEED, text: SEEDS[SEED], arrange: () => crafted('v7', JSON.stringify({ ...MANIFEST_V1, files: [...MANIFEST_V1.files, SEED], seeds: [] }), SEED, '# Test cases, a kit file now\n') },
  { name: 'a file of a tag whose manifest is not valid', path: NEXT, text: 'export const next = "torn";\n', arrange: () => { crafted('v7', '{', NEXT, 'export const next = "torn";\n'); tagCrafted(source.bare, 'v7.1', [{ path: NEXT, text: V6[NEXT] }]); }, ref: 'v7.1' },
  { name: 'a file its tag keeps in the source', path: NEXT, text: 'export const next = "kept";\n', arrange: () => { crafted('v7', JSON.stringify({ ...MANIFEST_V1, exclude: [...MANIFEST_V1.exclude, NEXT] }), NEXT, 'export const next = "kept";\n'); tagCrafted(source.bare, 'v7.1', [{ path: NEXT, text: V6[NEXT] }]); }, ref: 'v7.1' },
];

for (const { name, path, text, arrange, ref = 'v7' } of notShipped) {
  test(`a text no tag shipped as a kit file refuses an update: ${name}`, () => {
    arrange();
    const root = installedProject(source);
    writeFiles(root, { [path]: text });
    commitAll(root, 'a file at a path of the kit');

    const update = runUnchanged(root, ['update', '--ref', ref, '--json']);

    assert.equal(update.code, 1);
    assert.deepEqual(documentOf(update).inTheWay, [covered(path, 'already-there', 'replaced')]);
    assert.equal(documentOf(update).notCompared, null);
  });
}

test('the newest release that shipped the text is named, by its numbers and before a tag that is no release; a tag with no commit is skipped', () => {
  const text = 'export const gates = "old";\n';
  for (const tag of ['v9', 'v10', 'wip']) tagCrafted(source.bare, tag, [{ path: GATES, text }]);
  run(['update-ref', 'refs/tags/a-blob', run(['rev-parse', 'v1:README.md'], source.bare).trim()], source.bare);
  const root = installedProject(source);
  writeFileSync(join(root, GATES), text);

  const update = kit(root, 'update', '--ref', 'v6');

  assert.equal(update.code, 0, update.stderr);
  assert.ok(linesOf(update.stdout).includes(`replaced ${GATES} (equals what v10 shipped)`), update.stdout);
});
