import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changed, changedText, real } from './support.mjs';

const setting = (description, field) => description.settings.find((one) => one.field === field);
const extra = (description) => structuredClone(setting(description, 'tasks.atOnce'));
const withChoiceOf = (value) => (description) => Object.assign(setting(description, 'liftedBans').choices[1], { value });
const yesNo = (description) => Object.assign(extra(description), { field: 'night.work', kind: 'yesNo', default: true, whole: undefined, above: undefined, choices: [{ value: true, leads: 'Yes.' }, { value: false, leads: 'No.' }] });

const FAULTS = [
  ['a choice value over 200 characters as JSON', withChoiceOf(['x'.repeat(201)]), ['settings[1].choices[1].value: longer than 200 characters as JSON']],
  ['a backtick in a text', (d) => (d.beyond[0].sentence = 'Use `this`.'), ['beyond[0].sentence: not one line of at most 200 characters with no backtick']],
  ['a control character in a text', (d) => (d.beyond[0].name = 'Host\u0007 session'), ['beyond[0].name: not one line of at most 200 characters with no backtick']],
  ['U+200B in a text', (d) => (d.beyond[0].sentence = 'Host\u200bsession'), ['beyond[0].sentence: not one line of at most 200 characters with no backtick']],
  ['a backtick in the text of a choice', (d) => (d.settings[0].choices[0].leads = 'Use `one`.'), ['settings[0].choices[0].leads: not one line of at most 200 characters with no backtick']],
  ['an invisible character in a value', withChoiceOf(['a\u200bb']), ['settings[1].choices[1].value: a backtick, control or invisible character']],
  ['a text of a command over 200 characters', (d) => (d.capabilities.update.commands[0].run += ` ${'x'.repeat(200)}`), ['capabilities.update.commands[].run: not one line of at most 200 characters with no backtick']],
  ['two choices with one value', (d) => (setting(d, 'tasks.atOnce').choices[2].value = 3), ['settings[0].choices[2].value: the same as an earlier choice']],
  ['a default that is no choice', (d) => (setting(d, 'tasks.atOnce').default = 4), ['settings[0].default: no choice has it']],
  ['a field of six parts', (d) => (d.settings[0].field = 'a.b.c.d.e.f'), ['settings[0].field: not 1 to 5 dotted names']],
  ['a setting under another', (d) => d.settings.push({ ...extra(d), field: 'checks' }), ['settings[4].field: checks lies on checks.runOn','settings[4].field: checks lies on checks.localLimitMinutes']],
  ['a setting beside a setting under it', (d) => d.settings.push({ ...extra(d), field: 'checks.runOn.deeper' }), ['settings[4].field: checks.runOn.deeper lies on checks.runOn']],
  ['two settings on one field', (d) => d.settings.push(extra(d)), ['settings[4].field: tasks.atOnce lies on tasks.atOnce']],
  ['a question over 600 characters', (d) => (d.settings[0].question = 'x'.repeat(601)), ['settings[0].question: not one line of at most 600 characters with no backtick']],
  ['a yesNo without exactly true and false', (d) => d.settings.push({ ...yesNo(d), choices: [{ value: true, leads: 'Yes.' }, { value: 'no', leads: 'No.' }], default: true }), ['settings[4].choices: not exactly true and false']],
  ['clouds on another field than checks.runOn', (d) => (d.settings[0].clouds = setting(d, 'checks.runOn').clouds), ['settings[0].clouds: only for checks.runOn']],
  ['a start with no command', (d) => (d.capabilities.start = { files: ['scripts/autopilot/skill.mjs'] }), ['capabilities.start.commands: none']],
  ['a start that is lacked', (d) => (d.capabilities.start = 'lacks'), ['capabilities.start: required and not lacked']],
  ['a capability outside the 15 of the format', (d) => (d.capabilities.dreams = { files: ['scripts/autopilot/skill.mjs'] }), ['capabilities.dreams: not one of the capabilities of the format']],
  ['a field source', (d) => (d.source = 'file:///x.git'), ['description.source: not a field']],
  ['a field pin', (d) => (d.pin = { tag: 'v1' }), ['description.pin: not a field']],
  ['an unknown field in a setting', (d) => (d.settings[0].icon = 'x'), ['settings[0].icon: not a field']],
  ['a whole that is no boolean', (d) => (d.settings[0].whole = 'yes'), ['settings[0].whole: not true or false']],
];

test('TC-kit-profile-04 the real description fits every limit of the format', () => {
  assert.deepEqual(changed(() => {}), []);
});

for (const [name, change, problems] of FAULTS) {
  test(`TC-kit-profile-04 refuses ${name}`, () => {
    assert.deepEqual(changed(change), problems);
  });
}

test('TC-kit-profile-04 refuses 1e999 as a value, a number that is not finite', () => {
  const problems = changedText((text) => text.replace('"value":5,', '"value":1e999,'));

  assert.ok(problems.some((problem) => /not finite/.test(problem)), problems.join('\n'));
});

test('TC-kit-profile-04 a yesNo with exactly true and false fits', () => {
  assert.deepEqual(changed((d) => d.settings.push({ ...yesNo(d), held: ['scripts/autopilot/skill.mjs: step start'] })), []);
  assert.ok(real().settings.length > 0);
});
