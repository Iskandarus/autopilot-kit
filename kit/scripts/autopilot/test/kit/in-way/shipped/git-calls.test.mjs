import { TEMP } from '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { writeFiles } from '../../../config/support.mjs';
import { commitAll, kit, read, run } from '../../support.mjs';
import { documentOf, installedProject } from '../fixture.mjs';

const COUNT = 50;
const PATHS = Array.from({ length: COUNT }, (_, index) => `scripts/autopilot/many/file ${index}.mjs`);
const textsOf = (version) => Object.fromEntries(PATHS.map((path, index) => [path, `export const value = '${version} ${index}';\n`]));

function sourceOfMany() {
  const work = mkdtempSync(join(TEMP, 'kit-many-'));
  run(['init', '-q'], work);
  for (const tag of ['v1', 'v2']) {
    writeFiles(work, { 'autopilot-kit.json': '{ "files": ["scripts/"] }\n', ...textsOf(tag) });
    commitAll(work, tag);
    run(['tag', tag], work);
  }
  const bare = join(mkdtempSync(join(TEMP, 'kit-source-')), 'kit.git');
  run(['clone', '-q', '--bare', work, bare], TEMP);
  return { bare, url: pathToFileURL(bare).href };
}

const source = sourceOfMany();

/** Updates a project whose first `edited` kit files differ and are committed, and answers how many git processes ran. */
function gitProcesses(edited) {
  const root = installedProject(source);
  const paths = PATHS.slice(0, edited);
  for (const path of paths) writeFileSync(join(root, path), 'export const own = true;\n');
  commitAll(root, 'edit the kit in the project');
  const trace = mkdtempSync(join(TEMP, 'git-trace-'));
  process.env.GIT_TRACE2_EVENT = trace;
  let update;
  try {
    update = kit(root, 'update', '--ref', 'v2', '--allow-replace', '--json');
  } finally {
    delete process.env.GIT_TRACE2_EVENT;
  }
  assert.equal(update.code, 0, update.stdout);
  assert.deepEqual(documentOf(update).replaced.map(({ path }) => path), [...paths].sort());
  assert.equal(read(root, paths.at(-1)), textsOf('v2')[paths.at(-1)]);
  return readdirSync(trace).length;
}

test('TC-update-replaces-shipped-05 an allowed update starts as many git processes for 50 edited files as for one', () => {
  const forOne = gitProcesses(1);

  assert.ok(forOne > 0);
  assert.equal(gitProcesses(COUNT), forOne);
});
