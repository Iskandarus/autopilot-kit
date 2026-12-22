import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeFiles } from '../config/support.mjs';
import { GATES, editWithTheOldTime } from './in-way/fixture.mjs';
import { KIT_V1, commitAll, kit, kitSource, porcelain, read, sampleProject, snapshot } from './support.mjs';

const source = kitSource();

function assertRefusedUnchanged(root, args, cause) {
  const files = snapshot(root);
  const status = porcelain(root);
  const temp = readdirSync(TEMP).sort();

  const result = kit(root, ...args);

  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stderr, cause);
  assert.deepEqual(snapshot(root), files);
  assert.deepEqual(porcelain(root), status);
  assert.deepEqual(readdirSync(TEMP).sort(), temp);
}

test('install replaces a hand-kept copy git holds unchanged and names it', () => {
  const root = sampleProject({ 'scripts/autopilot/gates.mjs': 'export const handKept = true;\n' });

  const install = kit(root, 'install', '--from', source.url, '--ref', 'v1');

  assert.equal(install.code, 0, install.stderr);
  assert.match(install.stdout, /^replaced scripts\/autopilot\/gates\.mjs$/m);
  assert.equal(read(root, 'scripts/autopilot/gates.mjs'), KIT_V1['scripts/autopilot/gates.mjs']);
});

test('install refuses a file at a kit path that git does not hold, and changes nothing', () => {
  const root = sampleProject();
  writeFiles(root, { 'scripts/autopilot/skill.mjs': 'export const local = true;\n' });

  assertRefusedUnchanged(root, ['install', '--from', source.url, '--ref', 'v1'], /scripts\/autopilot\/skill\.mjs is already in the project with changes git does not hold/);
});

test('install refuses a hand-kept copy git calls unchanged when the commit holds other bytes, and changes nothing', () => {
  const root = sampleProject({ [GATES]: 'export const handKept = 1;\n' });
  editWithTheOldTime(root, GATES);

  assertRefusedUnchanged(root, ['install', '--from', source.url, '--ref', 'v1'], /scripts\/autopilot\/gates\.mjs is already in the project with changes git does not hold/);
});

const links = [
  { name: 'to a file', arrange: (root) => symlinkSync('own.mjs', join(root, GATES), 'file') },
  { name: 'to a folder', arrange: (root) => symlinkSync(mkdtempSync(join(TEMP, 'elsewhere-')), join(root, GATES), 'junction') },
  { name: 'to nothing', arrange: (root) => symlinkSync('gone.mjs', join(root, GATES), 'file') },
];

for (const { name, arrange } of links) {
  test(`TC-update-replaces-shipped-04 install over a committed symlink at a kit path names the symlink: ${name}`, () => {
    const root = sampleProject({ 'scripts/autopilot/own.mjs': 'export const own = true;\n' });
    arrange(root);
    commitAll(root, 'a symlink at a kit path');

    assertRefusedUnchanged(root, ['install', '--from', source.url, '--ref', 'v1'], new RegExp(`nothing changed:\\n- ${GATES.replaceAll('.', '\\.')} lies behind the symlink ${GATES.replaceAll('.', '\\.')} in the project\\n$`));
  });
}

test('install refuses a kit installed at another tag and points to update', () => {
  const root = sampleProject();
  assert.equal(kit(root, 'install', '--from', source.url, '--ref', 'v1').code, 0);
  commitAll(root, 'install the kit at v1');

  assertRefusedUnchanged(root, ['install', '--from', source.url, '--ref', 'v2'], /already installed at v1 .*: run update/);
});

test('update refuses a project with no lock and points to install', () => {
  const root = sampleProject();

  assertRefusedUnchanged(root, ['update', '--from', source.url, '--ref', 'v2'], /no autopilot-kit\.lock\.json in the project: run install first/);
});

test('a usage error exits 2 with the usage', () => {
  const root = sampleProject();

  const result = kit(root, 'install', '--ref', 'v1');

  assert.equal(result.code, 2);
  assert.match(result.stderr, /install needs --from <source>/);
  assert.match(result.stderr, /usage: node scripts\/autopilot\/kit\/kit\.mjs install/);
});
