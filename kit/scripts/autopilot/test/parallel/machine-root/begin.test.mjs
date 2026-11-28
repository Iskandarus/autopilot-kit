import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { afterEach, test } from 'node:test';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { caseFolder, servedProject, withFolder, withRoot } from './support.mjs';

const ISSUE = 7301;
const BRANCH = 'flutter/pause-upload';

let service;

afterEach(async () => {
  replaceRunner(null);
  await service?.close();
  service = null;
});

async function beginAndQa(t) {
  const project = await servedProject(join(t, 'autopilot-repo-x', 'main'), { rows: [{ issue: ISSUE, title: 'Pause an upload' }], board: { [ISSUE]: 'Todo' } });
  ({ service } = project);
  return {
    begun: await steps.begin(project.context, [String(ISSUE), BRANCH]),
    qa: await steps['qa-folder'](project.context, ['desktop', project.head]),
  };
}

const setExamples = [
  ['<T>/machine', (machine) => machine, '../example-wt'],
  ['<T>\\machine\\ with a trailing separator', (machine) => `${machine}${sep}`, '../example-wt'],
  ['<T>/machine with worktrees.folder ../example-wt/', (machine) => machine, '../example-wt/'],
];

for (const [name, value, folder] of setExamples) {
  test(`TC-machine-worktrees-root-01 with the variable set to ${name} begin and qa-folder land under the machine folder`, async () => {
    const t = caseFolder();
    const machine = join(t, 'machine');

    const { begun, qa } = await withFolder(folder, () => withRoot(value(machine), () => beginAndQa(t)));

    assert.equal(begun.ok, true);
    assert.equal(begun.path, join(machine, 'example-wt', 'flutter-pause-upload'));
    assert.equal(begun.created, true);
    assert.equal(qa.ok, true);
    assert.equal(qa.path, join(machine, 'example-wt', 'qa-desktop'));
    assert.equal(qa.created, true);
    assert.equal(existsSync(join(t, 'autopilot-repo-x', 'example-wt')), false);
  });
}

for (const [name, value] of [['absent', undefined], ['""', '']]) {
  test(`TC-machine-worktrees-root-01 with the variable ${name} begin and qa-folder land beside the project as before`, async () => {
    const t = caseFolder();

    const { begun, qa } = await withRoot(value, () => beginAndQa(t));

    assert.equal(begun.path, join(t, 'autopilot-repo-x', 'example-wt', 'flutter-pause-upload'));
    assert.equal(begun.created, true);
    assert.equal(qa.path, join(t, 'autopilot-repo-x', 'example-wt', 'qa-desktop'));
    assert.equal(qa.created, true);
    assert.equal(existsSync(join(t, 'machine')), false);
  });
}
