import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STATUS } from '../../parallel/project.mjs';
import { checkDescription } from './checker/check.mjs';
import { exportNames, stepKeys } from './checker/source.mjs';
import { changed, real, tree } from './support.mjs';

const SKILL = 'scripts/autopilot/skill.mjs';

test('TC-kit-profile-01 the real description is true for the kit at this commit and holds what the format asks', () => {
  const description = real();

  assert.deepEqual(checkDescription(description, tree), []);
  assert.equal(description.install.way, 'manifest');
  assert.ok(description.capabilities.start.commands.length >= 1);
  assert.ok(description.capabilities.tasks);
  assert.equal(description.capabilities.longRuns, 'lacks');
  assert.equal(description.beyond[0].name, 'Host session');
  assert.deepEqual(description.capabilities.board.words, STATUS);
  for (const item of description.install.seeds) assert.ok(tree.seeds.has(item.split(': ')[0]), item);
  assert.deepEqual(Object.keys(description).filter((key) => ['source', 'pin'].includes(key)), []);
  assert.ok(stepKeys(tree.read(SKILL)).includes('start'));
  assert.ok(exportNames(tree.read('scripts/autopilot/config/load.mjs')).includes('validConfig'));
});

const FAULTS = [
  ['a file the kit does not hold', (d) => d.capabilities.update.files.push('scripts/autopilot/nope.mjs'), 'update: scripts/autopilot/nope.mjs'],
  ['a step the table does not hold', (d) => Object.assign(d.capabilities.start.commands[0], { run: 'node skill nope', held: `${SKILL}: step nope` }), `start: ${SKILL}: step nope`],
  ['a host step, which is no step of the table', (d) => Object.assign(d.capabilities.start.commands[0], { run: 'node skill host-session', held: `${SKILL}: step host-session` }), `start: ${SKILL}: step host-session`],
  ['an export the module does not hold', (d) => d.capabilities.config.files.push('scripts/autopilot/config/load.mjs: export validConfigs'), 'config: scripts/autopilot/config/load.mjs: export validConfigs'],
  ['an export that is only a part of a name', (d) => d.capabilities.config.files.push('scripts/autopilot/config/load.mjs: export validConfig(raw'), 'config: scripts/autopilot/config/load.mjs: export validConfig(raw'],
  ['a command that is only the start of a literal', (d) => Object.assign(d.capabilities.update.commands[0], { run: 'node kit updat', held: 'scripts/autopilot/kit/kit.mjs: command updat' }), 'update: scripts/autopilot/kit/kit.mjs: command updat'],
  ['a text the file does not hold', (d) => d.beyond.splice(1, 0, { ...d.beyond[0], held: `${SKILL}: text nothing of this sort`, run: 'nothing of this sort' }), `beyond[1]: ${SKILL}: text nothing of this sort`],
  ['a file the manifest leaves out', (d) => d.capabilities.update.files.push('scripts/autopilot/test/support/temp.mjs'), 'update: scripts/autopilot/test/support/temp.mjs: the manifest leaves it out of the kit'],
  ['a kit file in the seeds', (d) => d.install.seeds.push('scripts/check-repo-form.mjs'), 'install: scripts/check-repo-form.mjs: not a seed of the manifest'],
  ['a run without the name of its held', (d) => (d.capabilities.start.commands[0].run = 'node scripts/autopilot/skill.mjs'), `start: run node scripts/autopilot/skill.mjs lacks the name of ${SKILL}: step start`],
  ['a state folder the kit does not use', (d) => d.state.push('.scratch/'), 'state: .scratch/: the kit names no such state folder'],
  ['words that differ from the board', (d) => (d.capabilities.board.words.todo = 'To do'), 'board: words differ from STATUS'],
  ['a setting held by nothing the kit has', (d) => d.settings[0].held.push('scripts/autopilot/config/rules.mjs: export DEFAULT_AT_TWICE'), 'settings[0]: scripts/autopilot/config/rules.mjs: export DEFAULT_AT_TWICE'],
];

for (const [number, [name, change, problem]] of FAULTS.entries()) {
  test(`TC-kit-profile-02 names ${name} (${number + 1})`, () => {
    assert.deepEqual(changed(change), [problem]);
  });
}
