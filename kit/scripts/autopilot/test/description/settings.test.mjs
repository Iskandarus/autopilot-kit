import assert from 'node:assert/strict';
import { test } from 'node:test';
import { READERS } from './checker/readers.mjs';
import { real } from './support.mjs';

const json = (value) => JSON.stringify(value);
const settingOf = (field) => real().settings.find((setting) => setting.field === field);

test('TC-kit-profile-03 every setting of the file has a reader, and no reader stands without its setting', () => {
  assert.deepEqual(real().settings.map((setting) => setting.field).sort(), Object.keys(READERS).sort());
});

test('TC-kit-profile-03 tasks.atOnce: 3 is the kit default and the loaded value, 1.5 and 0 are refused', () => {
  const setting = settingOf('tasks.atOnce');
  const reader = READERS['tasks.atOnce'];

  assert.equal(setting.default, reader.kitDefault);
  assert.equal(reader.fallback(), 3);
  for (const choice of setting.choices) assert.equal(reader.load(choice.value), choice.value);
  for (const value of [1.5, 0]) assert.throws(() => reader.load(value), /tasks\.atOnce/);
  assert.equal(setting.whole, true);
  assert.equal(setting.above, 0);
});

test('TC-kit-profile-03 liftedBans: [] is the loaded value, ["gh api"] is taken, ["x"] is refused, the bans offered are the keys of LIFTABLE', () => {
  const setting = settingOf('liftedBans');
  const reader = READERS.liftedBans;

  assert.deepEqual(setting.default, []);
  assert.deepEqual(reader.fallback(), []);
  for (const choice of setting.choices) assert.deepEqual(reader.load(choice.value), choice.value);
  assert.throws(() => reader.load(['x']), /liftedBans/);
  assert.deepEqual([...new Set(setting.choices.flatMap((choice) => choice.value))].sort(), [...reader.offered].sort());
});

test('TC-kit-profile-03 checks.runOn: local is the answer with neither the setting nor remote, the three are taken with remote, cloud and hybrid are refused without it', () => {
  const setting = settingOf('checks.runOn');
  const reader = READERS['checks.runOn'];

  assert.equal(setting.default, 'local');
  assert.equal(reader.fallback(), 'local');
  for (const choice of setting.choices) assert.equal(reader.load(choice.value), choice.value);
  assert.deepEqual(setting.choices.map((choice) => choice.value), ['local', 'cloud', 'hybrid']);
  for (const value of reader.refusedWithoutRemote) assert.throws(() => reader.loadWithoutRemote(value), /checks\.runOn/);
  assert.equal(reader.loadWithoutRemote('local'), 'local');
  assert.match(setting.choices.find((choice) => choice.value === 'cloud').leads, /account set up first/);
  assert.match(setting.choices.find((choice) => choice.value === 'hybrid').leads, /same account/);
});

test('TC-kit-profile-03 checks.localLimitMinutes: 5 is the kit default and the loaded value, false is taken, 0 is refused', () => {
  const setting = settingOf('checks.localLimitMinutes');
  const reader = READERS['checks.localLimitMinutes'];

  assert.equal(setting.default, reader.kitDefault);
  assert.equal(reader.fallback(), 5);
  for (const choice of setting.choices) assert.equal(json(reader.load(choice.value)), json(choice.value));
  assert.throws(() => reader.load(0), /localLimitMinutes/);
  assert.equal(setting.whole, undefined);
  assert.equal(reader.load(1.5), 1.5);
});

test('TC-kit-profile-03 the answers each reader names as refused are all refused', () => {
  for (const [field, reader] of Object.entries(READERS)) for (const value of reader.refused) assert.throws(() => reader.load(value), Error, `${field} ${json(value)}`);
});
