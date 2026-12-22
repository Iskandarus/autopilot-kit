import '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeFiles } from '../../../config/support.mjs';
import { KIT_V1, commitAll, kit, kitSource, read, run, tagCrafted } from '../../support.mjs';
import { GATES, HEADER, SKILL, WAYS, covered, documentOf, editedCause, installedProject, linesOf, runUnchanged } from '../fixture.mjs';

const GATES_V6 = 'export const gates = 6;\n';
const source = kitSource();
tagCrafted(source.bare, 'v6', [{ path: GATES, text: GATES_V6 }]);
tagCrafted(source.bare, 'broken', [{ path: SKILL, text: 'export const skill = "broken";\n' }]);
const tree = run(['rev-parse', 'broken^{tree}'], source.bare).trim();
rmSync(join(source.bare, 'objects', tree.slice(0, 2), tree.slice(2)), { force: true });

function projectWithAnOlderText() {
  const root = installedProject(source, {}, 'v2');
  writeFiles(root, { [GATES]: KIT_V1[GATES] });
  commitAll(root, 'an older text of the kit');
  return root;
}

function assertNotCompared(line) {
  const said = `not compared with the tags of ${source.url}: git fetch failed: `;
  assert.ok(line.startsWith(said) && line.length > said.length, line);
}

test('TC-update-replaces-shipped-02 when the tags of the source cannot be read an update replaces nothing unasked and says why', () => {
  const root = projectWithAnOlderText();

  const text = runUnchanged(root, ['update', '--ref', 'v6']);
  const asJson = runUnchanged(root, ['update', '--ref', 'v6', '--json']);

  assert.equal(text.code, 1);
  assert.deepEqual(linesOf(text.stderr), [HEADER, `- ${editedCause(GATES)}`, WAYS]);
  assert.equal(linesOf(text.stdout).length, 1);
  assertNotCompared(linesOf(text.stdout)[0]);
  const answer = documentOf(asJson);
  assert.equal(asJson.code, 1);
  assert.deepEqual([answer.result, answer.canReplace, answer.inTheWay], ['refused', true, [covered(GATES, 'edited', 'replaced')]]);
  assertNotCompared(answer.notCompared);
  assert.deepEqual(answer.lines, [answer.notCompared]);
});

test('an allowed update goes on when the tags cannot be read, and says so', () => {
  const root = projectWithAnOlderText();

  const update = kit(root, 'update', '--ref', 'v6', '--allow-replace', '--json');

  assert.equal(update.code, 0, update.stderr);
  const answer = documentOf(update);
  assert.equal(read(root, GATES), GATES_V6);
  assert.deepEqual(answer.replaced, [{ path: GATES, kind: 'edited', outcome: 'replaced', because: 'allowed', shippedIn: null }]);
  assertNotCompared(answer.notCompared);
  assert.equal(answer.lines.at(-1), answer.notCompared);
});

test('at the tag already installed an update whose source cannot be read names the edited file and says why it was not compared', () => {
  const root = projectWithAnOlderText();

  const update = runUnchanged(root, ['update', '--ref', 'v2']);

  assert.equal(update.code, 1);
  assert.deepEqual(linesOf(update.stderr), [HEADER, `- ${editedCause(GATES)}`, WAYS]);
  assertNotCompared(linesOf(update.stdout)[0]);
});

test('an update with nothing in its way does not read the other tags', () => {
  const root = installedProject(source, {}, 'v2');

  const update = kit(root, 'update', '--ref', 'v6');

  assert.equal(update.code, 0, update.stderr);
  assert.ok(!update.stdout.includes('not compared'), update.stdout);
});
