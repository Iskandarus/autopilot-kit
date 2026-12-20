import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import fs, { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { afterEach, mock, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { SETTINGS } from '../../host/settings.mjs';
import { refusedBy } from '../support/deny/rules.mjs';
import { LIFTED_ENTRY, readJson } from './lifted-bans/support.mjs';
import { ARGS, UNCOVERED, configWith, hostedProject } from './support.mjs';

const OWN = 'Bash(*EXAMPLE_SECRET*)';
const LIFTING = { bans: ['gh api'] };
const kitDeny = () => readJson(SETTINGS).permissions.deny;

afterEach(() => {
  mock.restoreAll();
  syncBuiltinESMExports();
  useConfig(null);
});

test('TC-host-session-step-02 a merged "gh api" and an uncovered token variable build the settings, anew after a session overwrote them', async () => {
  const project = hostedProject({ merged: configWith({ ...LIFTING, tokenVariable: UNCOVERED }) });
  const kit = readJson(SETTINGS);
  const wanted = { ...kit, permissions: { ...kit.permissions, deny: [...kit.permissions.deny.filter((entry) => entry !== 'Bash(gh api *)'), OWN] } };

  const first = await project.hostSession(...ARGS);
  assert.equal(first.ok, true);
  assert.equal(first.settings, project.built);
  assert.deepEqual(first.warnings, []);
  const content = readFileSync(project.built, 'utf8');
  assert.deepEqual(JSON.parse(content), wanted);

  writeFileSync(project.built, '{}');
  assert.deepEqual(await project.hostSession(...ARGS), first);
  assert.equal(readFileSync(project.built, 'utf8'), content);
});

test('TC-denies-behind-a-prefix-04 a lifted "gh api" runs with a variable in front, while gh repo and an option right after gh stay refused', async () => {
  const project = hostedProject({ merged: configWith(LIFTING) });

  const { settings } = await project.hostSession(...ARGS);

  const { deny } = readJson(settings).permissions;
  for (const command of ['gh api user', 'gh api --hostname h user', 'GH_REPO=a/b gh api user']) assert.deepEqual(refusedBy(deny, command), [], command);
  for (const command of ['gh repo delete a/b', 'GH_REPO=a/b gh repo view']) assert.deepEqual(refusedBy(deny, command), ['Bash(gh repo *)'], command);
  assert.deepEqual(refusedBy(deny, 'gh --hostname h api user'), ['Bash(gh -*)']);
});

for (const [name, configs] of [
  ['the working file', { merged: configWith(), working: configWith(LIFTING) }],
  ['a commit on local main', { merged: configWith(), local: configWith(LIFTING) }],
  ['a repository with no refs/remotes/origin/main', { merged: null, local: configWith(LIFTING) }],
]) {
  test(`TC-host-session-step-03 "gh api" only in ${name} lifts nothing`, async () => {
    const project = hostedProject(configs);

    const answer = await project.hostSession(...ARGS);

    assert.equal(answer.ok, true);
    assert.equal(answer.settings, SETTINGS);
    assert.equal(kitDeny().includes('Bash(gh api *)'), true);
    assert.equal(existsSync(project.built), false);
  });
}

test('TC-host-session-step-05 settings that cannot be written refuse the session when the deny of its token variable would be lost', async () => {
  const project = hostedProject({ merged: configWith({ tokenVariable: UNCOVERED }) });
  mkdirSync(project.built, { recursive: true });

  const answer = await project.hostSession(...ARGS);

  assert.deepEqual(Object.keys(answer), ['ok', 'reason']);
  assert.equal(answer.ok, false);
  assert.match(answer.reason, /^session-settings\.json cannot be written \(\w+\)/);
});

test('TC-host-session-step-05 settings that cannot be written name the kit\'s file and warn when only a lifted ban is lost', async () => {
  const project = hostedProject({ merged: configWith(LIFTING) });
  mkdirSync(project.built, { recursive: true });

  const answer = await project.hostSession(...ARGS);

  assert.equal(answer.ok, true);
  assert.equal(answer.settings, SETTINGS);
  assert.equal(kitDeny().includes(LIFTED_ENTRY), true);
  assert.equal(answer.warnings.length, 1);
  assert.match(answer.warnings[0], /^session-settings\.json cannot be written \(\w+\), so the ban on gh api stays\.$/);
});

test('a token variable changed only in the working file leaves the merged one denied beside it', async () => {
  const project = hostedProject({ merged: configWith({ tokenVariable: UNCOVERED }), working: configWith({ tokenVariable: 'OTHER_KEY' }) });

  const { settings } = await project.hostSession(...ARGS);

  assert.deepEqual(readJson(settings).permissions.deny, [...kitDeny(), OWN, 'Bash(*OTHER_KEY*)']);
});

for (const [name, content] of [['not JSON', '{'], ['without a deny list', '{}']]) {
  test(`a settings file of the kit that is ${name} refuses the session`, async () => {
    const project = hostedProject();
    const read = fs.readFileSync;
    mock.method(fs, 'readFileSync', (path, ...rest) => (path === SETTINGS ? content : read(path, ...rest)));
    syncBuiltinESMExports();

    const answer = await project.hostSession(...ARGS);

    assert.equal(answer.ok, false);
    assert.equal('settings' in answer, false);
    assert.match(answer.reason, /^The kit's settings\.json cannot be read/);
  });
}
