import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { commitAll, kit, kitSource, porcelain, sampleProject, snapshot } from './support.mjs';

const source = kitSource();

function installedProject() {
  const root = sampleProject();
  const install = kit(root, 'install', '--from', source.url, '--ref', 'v1');
  assert.equal(install.code, 0, install.stderr);
  commitAll(root, 'install the kit at v1');
  return root;
}

const examples = [
  {
    name: 'a kit file edited in the project',
    arrange: (root) => appendFileSync(join(root, 'scripts/autopilot/gates.mjs'), 'export const local = true;\n'),
    args: ['update', '--ref', 'v2'],
    causes: [/scripts\/autopilot\/gates\.mjs of the kit was edited in the project/],
  },
  {
    name: 'v3 ships the project configuration and an agent',
    args: ['update', '--ref', 'v3'],
    causes: [/the kit ships autopilot\.config\.json, which the project owns/, /the kit ships \.claude\/agents\/backend\.md, which the project owns/],
  },
  {
    name: 'a tag that does not exist',
    args: ['update', '--ref', 'v9'],
    causes: [/the tag v9 does not exist in file:/],
  },
  {
    name: 'a source that does not exist',
    args: ['update', '--ref', 'v2', '--from', pathToFileURL(join(TEMP, 'no-such-kit.git')).href],
    causes: [/the source file:.*no-such-kit\.git does not exist or cannot be read/],
  },
];

for (const example of examples) {
  test(`TC-kit-install-update-02 an update that cannot apply exits 1 naming the cause and changes nothing: ${example.name}`, () => {
    const root = installedProject();
    example.arrange?.(root);
    const files = snapshot(root);
    const status = porcelain(root);
    const temp = readdirSync(TEMP).sort();

    const update = kit(root, ...example.args);

    assert.equal(update.code, 1, update.stdout);
    assert.match(update.stderr, /update refused, nothing changed/);
    for (const cause of example.causes) assert.match(update.stderr, cause);
    assert.deepEqual(snapshot(root), files);
    assert.deepEqual(porcelain(root), status);
    assert.deepEqual(readdirSync(TEMP).sort(), temp);
  });
}

const sameTag = [
  { name: 'a kit file edited', arrange: (root) => appendFileSync(join(root, 'scripts/autopilot/gates.mjs'), 'export const local = true;\n'), cause: '- scripts/autopilot/gates.mjs of the kit was edited in the project: its hash differs from the lock' },
  { name: 'a kit file removed', arrange: (root) => rmSync(join(root, 'scripts/autopilot/gates.mjs')), cause: '- scripts/autopilot/gates.mjs of the kit was removed in the project' },
];

for (const example of sameTag) {
  test(`TC-creator-setup-02 an update to the tag the lock holds compares every locked hash before it says already at: ${example.name}`, () => {
    const root = installedProject();
    example.arrange(root);
    const files = snapshot(root);

    const update = kit(root, 'update', '--ref', 'v1');

    assert.equal(update.code, 1, update.stdout);
    assert.deepEqual(update.stderr.trim().split(/\r?\n/), ['kit: update refused, nothing changed:', example.cause]);
    assert.doesNotMatch(update.stdout, /already at/);
    assert.deepEqual(snapshot(root), files);
  });
}

test('TC-creator-setup-02 an update to the tag the lock holds says already at when every locked hash matches', () => {
  const root = installedProject();

  const update = kit(root, 'update', '--ref', 'v1');

  assert.equal(update.code, 0, update.stderr);
  assert.equal(update.stdout.trim(), 'already at v1');
});
