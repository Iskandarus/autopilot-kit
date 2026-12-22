import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runKit } from '../../../kit/kit.mjs';
import { commitAll, kitSource, read, sampleProject, snapshot } from '../support.mjs';
import { GATES, HOOK, OLD, edit, installedProject } from './fixture.mjs';

const source = kitSource();
const MEANWHILE = 'export const meanwhile = true;\n';

/** The file system of a run in which `change` happens after the plan read the project and before the first write. */
function changingBeforeTheFirstWrite(change) {
  let changed = false;
  return {
    ...nodeFs,
    mkdirSync(...args) {
      if (!changed) change();
      changed = true;
      return nodeFs.mkdirSync(...args);
    },
  };
}

function projectWithEdits() {
  const root = installedProject(source);
  edit(root, GATES);
  edit(root, OLD);
  commitAll(root, 'edit the kit in the project');
  rmSync(join(root, HOOK));
  return root;
}

const changes = [
  { name: 'the file to replace is edited', path: GATES, change: (file) => writeFileSync(file, MEANWHILE) },
  { name: 'the file to remove is edited', path: OLD, change: (file) => writeFileSync(file, MEANWHILE) },
  { name: 'the file to remove is deleted', path: OLD, change: (file) => rmSync(file) },
  { name: 'the file to put back is there again', path: HOOK, change: (file) => writeFileSync(file, MEANWHILE) },
];

for (const { name, path, change } of changes) {
  test(`TC-update-replaces-allowed-02 an allowed update fails when a file changes between its plan and its write, keeps the new bytes and puts every other file back: ${name}`, () => {
    const root = projectWithEdits();
    const temp = readdirSync(TEMP).sort();
    let meanwhile;
    const fs = changingBeforeTheFirstWrite(() => {
      change(join(root, path));
      meanwhile = snapshot(root);
    });

    const result = runKit(['update', '--ref', 'v2', '--allow-replace'], root, { fs });

    assert.equal(result.code, 1);
    assert.deepEqual(result.err, [`kit: update failed and changed nothing: ${path} changed while the kit ran: run the command again`]);
    assert.deepEqual(result.out, []);
    assert.deepEqual(snapshot(root), meanwhile);
    assert.deepEqual(readdirSync(TEMP).sort(), temp);
  });
}

test('an update with no permission fails over an unedited kit file that changes between its plan and its write', () => {
  const root = installedProject(source);
  const fs = changingBeforeTheFirstWrite(() => writeFileSync(join(root, GATES), MEANWHILE));

  const result = runKit(['update', '--ref', 'v2'], root, { fs });

  assert.equal(result.code, 1);
  assert.equal(read(root, GATES), MEANWHILE);
});

test('an install fails over a hand-kept copy that changes between its plan and its write', () => {
  const root = sampleProject({ [GATES]: 'export const handKept = 1;\n' });
  const fs = changingBeforeTheFirstWrite(() => writeFileSync(join(root, GATES), MEANWHILE));

  const result = runKit(['install', '--from', source.url, '--ref', 'v1'], root, { fs });

  assert.equal(result.code, 1);
  assert.deepEqual(result.err, [`kit: install failed and changed nothing: ${GATES} changed while the kit ran: run the command again`]);
  assert.equal(read(root, GATES), MEANWHILE);
});

const answers = [
  { result: 'failed', undo: {}, reasons: [`${GATES} changed while the kit ran: run the command again`] },
  {
    result: 'half-done',
    undo: { unlinkSync: () => { throw Object.assign(new Error('locked'), { code: 'EPERM' }); } },
    reasons: [`${GATES} changed while the kit ran: run the command again`, `could not remove ${HOOK} (EPERM)`],
  },
];

for (const { result, undo, reasons } of answers) {
  test(`an update that stops midway answers ${result} under --json with its reasons`, () => {
    const root = projectWithEdits();
    const fs = { ...changingBeforeTheFirstWrite(() => writeFileSync(join(root, GATES), MEANWHILE)), ...undo };

    const { code, out } = runKit(['update', '--ref', 'v2', '--allow-replace', '--json'], root, { fs });

    assert.equal(code, 1);
    assert.equal(out.length, 1);
    assert.deepEqual(JSON.parse(out[0]), { format: 1, result, from: 'v1', to: 'v2', canReplace: false, inTheWay: [], replaced: [], reasons, notCompared: null, lines: [] });
  });
}
