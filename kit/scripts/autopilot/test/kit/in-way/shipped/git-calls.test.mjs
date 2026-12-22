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
  for (const tag of ['v1', 'v2', 'v3']) {
    writeFiles(work, { 'autopilot-kit.json': '{ "files": ["scripts/"] }\n', ...textsOf(tag) });
    commitAll(work, tag);
    run(['tag', tag], work);
  }
  const bare = join(mkdtempSync(join(TEMP, 'kit-source-')), 'kit.git');
  run(['clone', '-q', '--bare', work, bare], TEMP);
  return { bare, url: pathToFileURL(bare).href };
}

const source = sourceOfMany();

/** Runs an update of a project whose first `count` kit files hold other texts and are committed, and answers how many git processes ran. */
function gitProcesses(count, { textOf, ref, options, because }) {
  const root = installedProject(source);
  const paths = PATHS.slice(0, count);
  for (const path of paths) writeFileSync(join(root, path), textOf(path));
  commitAll(root, 'other texts at the paths of the kit');
  const trace = mkdtempSync(join(TEMP, 'git-trace-'));
  process.env.GIT_TRACE2_EVENT = trace;
  let update;
  try {
    update = kit(root, 'update', '--ref', ref, '--json', ...options);
  } finally {
    delete process.env.GIT_TRACE2_EVENT;
  }
  assert.equal(update.code, 0, update.stdout);
  assert.deepEqual(documentOf(update).replaced.map((entry) => [entry.path, entry.because]), [...paths].sort().map((path) => [path, because]));
  assert.equal(read(root, paths.at(-1)), textsOf(ref)[paths.at(-1)]);
  return readdirSync(trace).length;
}

const EDITED = { textOf: () => 'export const own = true;\n', ref: 'v2', options: ['--allow-replace'], because: 'allowed' };
const SHIPPED = { textOf: (path) => textsOf('v2')[path], ref: 'v3', options: [], because: 'shipped' };

test('TC-update-replaces-shipped-05 an allowed update starts as many git processes for 50 edited files as for one', () => {
  const forOne = gitProcesses(1, EDITED);

  assert.ok(forOne > 0);
  assert.equal(gitProcesses(COUNT, EDITED), forOne);
});

test('an update starts as many git processes for 50 files a tag shipped as for one', () => {
  assert.equal(gitProcesses(COUNT, SHIPPED), gitProcesses(1, SHIPPED));
});
