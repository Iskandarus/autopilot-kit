import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { TEAM_RECORD, commitAll, kit, kitSource, porcelain, sampleProject, snapshot } from './support.mjs';

const source = kitSource();

const HEADER = 'kit: update refused, nothing changed:';
const WAYS = "a kit file is changed only in the kit: either make it a kit task, the same for every project, that reaches this project with a kit tag, or move the behaviour into the project's own files and put the kit file back as the kit ships it (see .claude/rules/autopilot-kit.md)";
const EDITED = '- scripts/autopilot/gates.mjs of the kit was edited in the project: its hash differs from the lock';
const REMOVED = '- scripts/autopilot/skill.mjs of the kit was removed in the project';
const OWNED = ['- the kit ships .claude/agents/backend.md, which the project owns', '- the kit ships autopilot.config.json, which the project owns'];
const ALREADY_THE_PROJECTS = ['- .claude/agents/backend.md is new in the kit and already a file of the project', '- autopilot.config.json is new in the kit and already a file of the project'];

const stderrLines = (result) => result.stderr.trim().split(/\r?\n/);
const editGates = (root) => appendFileSync(join(root, 'scripts/autopilot/gates.mjs'), 'export const local = true;\n');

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
    assert.deepEqual(update.stderr.trim().split(/\r?\n/), ['kit: update refused, nothing changed:', example.cause, WAYS]);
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

test('TC-kit-file-rule-03 an update over a kit file edited in the project ends with the ways line and changes nothing', () => {
  const root = installedProject();
  editGates(root);
  const files = snapshot(root);
  const status = porcelain(root);
  const temp = readdirSync(TEMP).sort();

  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(update.code, 1, update.stdout);
  assert.deepEqual(stderrLines(update), [HEADER, EDITED, WAYS]);
  assert.deepEqual(snapshot(root), files);
  assert.deepEqual(porcelain(root), status);
  assert.deepEqual(readdirSync(TEMP).sort(), temp);
});

const editedAndRemoved = [
  { ref: 'v1', expected: [HEADER, EDITED, REMOVED, WAYS] },
  { ref: 'v3', expected: [HEADER, ...OWNED, EDITED, REMOVED, ...ALREADY_THE_PROJECTS, WAYS] },
];

for (const example of editedAndRemoved) {
  test(`TC-kit-file-rule-04 one edited and one removed kit file give each cause once and the ways line once, last: --ref ${example.ref}`, () => {
    const root = installedProject();
    editGates(root);
    rmSync(join(root, 'scripts/autopilot/skill.mjs'));

    const update = kit(root, 'update', '--ref', example.ref);
    const lines = stderrLines(update);

    assert.equal(update.code, 1, update.stdout);
    for (const cause of [EDITED, REMOVED, WAYS]) assert.equal(lines.filter((line) => line === cause).length, 1, cause);
    assert.equal(lines.at(-1), WAYS);
    assert.doesNotMatch(update.stdout, /already at/);
    assert.deepEqual(lines, example.expected);
  });
}

const noKitFileChanged = [
  { name: 'v3 ships the project configuration and an agent', args: ['update', '--ref', 'v3'], expected: [HEADER, ...OWNED, ...ALREADY_THE_PROJECTS] },
  { name: 'a team record that is not JSON', arrange: (root) => writeFileSync(join(root, TEAM_RECORD), '{ not json\n'), args: ['update', '--ref', 'v2'], expected: [HEADER, `- ${TEAM_RECORD} is not valid JSON`] },
  { name: 'a tag that does not exist', args: ['update', '--ref', 'v9'], expected: [HEADER, /^- the tag v9 does not exist in file:/] },
];

for (const example of noKitFileChanged) {
  test(`TC-kit-file-rule-05 a refusal with no kit file edited or removed carries no ways line: ${example.name}`, () => {
    const root = installedProject();
    example.arrange?.(root);

    const update = kit(root, ...example.args);
    const lines = stderrLines(update);

    assert.equal(update.code, 1, update.stdout);
    assert.equal(lines.length, example.expected.length, update.stderr);
    example.expected.forEach((expected, index) => (expected instanceof RegExp ? assert.match(lines[index], expected) : assert.equal(lines[index], expected)));
    assert.deepEqual(lines.filter((line) => line.includes('kit task')), []);
  });
}
