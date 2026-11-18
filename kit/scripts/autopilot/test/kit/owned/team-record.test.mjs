import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { TEAM_FILES_V4, TEAM_RECORD, commitAll, kit, kitSource, porcelain, read, sampleProject, sha256, snapshot } from '../support.mjs';

const source = kitSource();

const TEAM = {
  'CLAUDE.md': '# The project\n',
  '.claude/agents/backend.md': '# Backend\n',
  '.claude/settings.json': '{ "permissions": {} }\n',
  'docs/workflow/team.md': '# The team of the project\n',
};

const recordOf = (files) => `${JSON.stringify({ creator: 'a'.repeat(40), spec: { spec: 1 }, files: Object.fromEntries(Object.keys(files).sort().map((path) => [path, sha256(files[path])])) }, null, 2)}\n`;

function recordedProject() {
  const root = sampleProject({ ...TEAM, [TEAM_RECORD]: recordOf(TEAM) });
  const install = kit(root, 'install', '--from', source.url, '--ref', 'v1');
  assert.equal(install.code, 0, install.stderr);
  commitAll(root, 'install the kit at v1');
  return root;
}

const bytesOf = (root) => Object.fromEntries([...Object.keys(TEAM), TEAM_RECORD].map((path) => [path, read(root, path)]));

test('TC-creator-edit-mode-05 an update keeps the files of the team record as they are and reports only kit files', () => {
  const root = recordedProject();
  const before = bytesOf(root);

  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(update.code, 0, update.stderr);
  const reported = update.stdout.trim().split(/\r?\n/).slice(1).map((line) => line.split(' ').pop());
  assert.ok(reported.length > 0, update.stdout);
  for (const path of reported) assert.ok(path.startsWith('scripts/autopilot/'), `${path} is not a kit file`);
  assert.deepEqual(bytesOf(root), before);
});

const refusals = [
  { name: 'v4 ships two files of the record', mode: 'update', ref: 'v4', named: Object.keys(TEAM_FILES_V4) },
  { name: 'v5 ships the record itself', mode: 'update', ref: 'v5', named: [TEAM_RECORD] },
  { name: 'an install of v4 over the record', mode: 'install', ref: 'v4', named: Object.keys(TEAM_FILES_V4), fresh: true },
];

for (const example of refusals) {
  test(`TC-creator-edit-mode-05 a kit tag that ships a file of the team record is refused and nothing changes: ${example.name}`, () => {
    const root = example.fresh ? sampleProject({ ...TEAM, [TEAM_RECORD]: recordOf(TEAM) }) : recordedProject();
    const files = snapshot(root);
    const status = porcelain(root);
    const temp = readdirSync(TEMP).sort();

    const result = kit(root, example.mode, ...(example.fresh ? ['--from', source.url] : []), '--ref', example.ref);

    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stderr, new RegExp(`${example.mode} refused, nothing changed`));
    for (const path of example.named) assert.ok(result.stderr.includes(`- the kit ships ${path}, which the project owns`), result.stderr);
    assert.deepEqual(snapshot(root), files);
    assert.deepEqual(porcelain(root), status);
    assert.deepEqual(readdirSync(TEMP).sort(), temp);
  });
}

test('TC-creator-edit-mode-05 a team record that is not JSON refuses the update and changes nothing', () => {
  const root = recordedProject();
  writeFileSync(join(root, TEAM_RECORD), '{ not json\n');
  commitAll(root, 'break the record');
  const files = snapshot(root);

  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(update.code, 1, update.stdout);
  assert.deepEqual(update.stderr.trim().split(/\r?\n/), ['kit: update refused, nothing changed:', `- ${TEAM_RECORD} is not valid JSON`]);
  assert.deepEqual(snapshot(root), files);
});
