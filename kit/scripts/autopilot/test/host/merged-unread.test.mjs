import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { SETTINGS } from '../../host/settings.mjs';
import { replaceRunner } from '../../shell.mjs';
import { readJson } from './lifted-bans/support.mjs';
import { ARGS, UNCOVERED, configWith, hostedProject } from './support.mjs';

const UNREAD = 'autopilot.config.json on origin/main cannot be read, so no ban is lifted and only the token variable of the working file is denied.';
const NO_VARIABLE = 'service.tokenVariable of autopilot.config.json on origin/main is missing or not of its form, so only the token variable of the working file is denied.';
const LIFTING = { bans: ['gh api'], tokenVariable: UNCOVERED };
const kitDeny = () => readJson(SETTINGS).permissions.deny;

let inner = null;

afterEach(() => {
  if (inner) replaceRunner(inner);
  inner = null;
  useConfig(null);
});

/** Lets the `git show` calls whose number, from 1, `fails` names answer as a failed one; answers the count of all of them. */
function failingShow(fails) {
  const seen = { reads: 0 };
  inner = replaceRunner((command, args, options) => {
    if (command !== 'git' || args[0] !== 'show') return inner(command, args, options);
    seen.reads += 1;
    return fails.includes(seen.reads) ? { ok: false, status: 128, timedOut: false, stdout: '', stderr: 'fatal: not now' } : inner(command, args, options);
  });
  return seen;
}

const withoutService = () => ({ ...configWith(), service: undefined });

for (const [name, merged, warning] of [
  ['no refs/remotes/origin/main', null, UNREAD],
  ['a file that is not JSON', '{', UNREAD],
  ['a file that holds null', 'null', UNREAD],
  ['no service', withoutService(), NO_VARIABLE],
  ['a token variable that is not of the form', configWith({ tokenVariable: 'example secret' }), NO_VARIABLE],
  ['a token variable that is no text', configWith({ tokenVariable: 5 }), NO_VARIABLE],
]) {
  test(`${name} on origin/main gives a warning that the merged token variable is not denied`, async () => {
    const project = hostedProject({ merged, local: configWith() });

    const answer = await project.hostSession(...ARGS);

    assert.equal(answer.ok, true);
    assert.equal(answer.settings, SETTINGS);
    assert.deepEqual(answer.warnings, [warning]);
  });
}

test('a merged configuration that cannot be read leaves the token variable of the working file denied', async () => {
  const project = hostedProject({ merged: null, local: configWith({ tokenVariable: UNCOVERED }) });

  const { settings, warnings } = await project.hostSession(...ARGS);

  assert.deepEqual(readJson(settings).permissions.deny, [...kitDeny(), 'Bash(*EXAMPLE_SECRET*)']);
  assert.deepEqual(warnings, [UNREAD]);
});

test('a merged token variable that is not of the form leaves the merged ban lifted', async () => {
  const project = hostedProject({ merged: configWith({ bans: ['gh api'], tokenVariable: 'example secret' }), working: configWith() });

  const { settings, warnings } = await project.hostSession(...ARGS);

  assert.deepEqual(readJson(settings).permissions.deny, kitDeny().filter((entry) => entry !== 'Bash(gh api *)'));
  assert.deepEqual(warnings, [NO_VARIABLE]);
});

test('the merged configuration is read once, so a failed read never lifts a ban and loses the deny of the merged variable', async () => {
  const project = hostedProject({ merged: configWith(LIFTING), working: configWith() });
  const seen = failingShow([1]);

  const answer = await project.hostSession(...ARGS);

  assert.equal(answer.settings, SETTINGS);
  assert.deepEqual(answer.warnings, [UNREAD]);
  assert.equal(seen.reads, 1);
});
