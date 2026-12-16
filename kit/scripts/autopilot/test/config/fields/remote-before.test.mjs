import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { checksConfigHash } from '../../../checks/record.mjs';
import { useConfig } from '../../../config/active.mjs';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { ENTRY, REMOTE, SHORT, fakeAws, remoteConfig, removeAccounts, restoreRunner, runStep, twoCommits, writeAccounts } from '../../checks/remote/support.mjs';

const HASH_TODAY = '0ad9982bffc8fb4b439002e054efa2007f4a4719729716fe606591102ad77fed';
const STEPS = [['node', 'steps/one.mjs'], ['node', 'steps/two.mjs', '--add-project']];
const OVERRIDES_MOST = 8192;
const FORMS = { complete: REMOTE, short: SHORT };

let previous = null;

afterEach(() => {
  restoreRunner();
  removeAccounts();
  if (previous) useConfig(previous);
  previous = null;
});

const loaded = (remote) => validConfig(remoteConfig(remote));

function refusalOf(remote) {
  try {
    loaded(remote);
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    return error.message;
  }
  return assert.fail('the configuration loaded');
}

/** The step run by name on the fake `aws` for the project whose section is `remote`: its JSON line and the calls of `aws`. */
async function stepWith(remote) {
  previous = useConfig(loaded(remote));
  const { root, a } = twoCommits();
  const fake = fakeAws();
  const { json } = await runStep(['pytest -q', a], { root });
  return { json, fake };
}

for (const [form, remote] of Object.entries(FORMS)) {
  test(`TC-container-commit-steps-04 remote.before loads in the ${form} section`, () => {
    assert.deepEqual(loaded({ ...remote, before: STEPS }).remote, { ...remote, before: STEPS });
    assert.deepEqual(loaded({ ...remote, before: [] }).remote.before, []);
  });

  test(`TC-container-commit-steps-04 in the ${form} section an absent or empty before keeps today's checks hash and a step changes it`, () => {
    assert.equal(checksConfigHash(loaded(remote)), HASH_TODAY);
    assert.equal(checksConfigHash(loaded({ ...remote, before: [] })), HASH_TODAY);
    const one = checksConfigHash(loaded({ ...remote, before: STEPS.slice(0, 1) }));
    const two = checksConfigHash(loaded({ ...remote, before: STEPS }));
    assert.equal(new Set([HASH_TODAY, one, two]).size, 3);
  });

  for (const [before, line] of [
    ['x', 'autopilot.config.json: remote.before must be a list.'],
    [[[]], 'autopilot.config.json: remote.before[0] must be a list that is not empty.'],
    [[['node', '']], 'autopilot.config.json: remote.before[0][1] is missing or not of its form.'],
  ]) {
    test(`TC-container-commit-steps-04 the ${form} section with remote.before ${JSON.stringify(before)} is refused: ${line}`, () => {
      assert.equal(refusalOf({ ...remote, before }), line);
    });
  }
}

test('TC-container-commit-steps-04 before in the machine\'s account entry is refused at the run with no aws call', async () => {
  writeAccounts({ main: { ...ENTRY, before: STEPS } });

  const { json, fake } = await stepWith(SHORT);

  assert.deepEqual([json.result, json.reason], ['refused', 'cloud-accounts.json: main.before is not a field.']);
  assert.deepEqual(fake.calls, []);
});

test('TC-container-commit-steps-04 a command with steps whose overrides pass 8192 characters is refused before run-task with no aws call', async () => {
  const { json, fake } = await stepWith({ ...REMOTE, before: [['node', 'x'.repeat(OVERRIDES_MOST)]] });

  assert.equal(json.result, 'refused');
  assert.match(json.reason, /^The overrides of the task take \d+ characters with the command and its steps, more than the 8192 AWS takes\.$/);
  assert.deepEqual(fake.calls, []);
});

test('overrides that pass 8192 characters only with the archive URL are refused after the presign, with no run-task', async () => {
  const fits = await stepWith({ ...REMOTE, before: [['node', 'x']] });
  const length = JSON.stringify(fits.fake.of('ecs run-task')[0].parameters[1]).length;
  restoreRunner();
  useConfig(previous);
  previous = null;

  const { json, fake } = await stepWith({ ...REMOTE, before: [['node', 'x'.repeat(OVERRIDES_MOST - length + 2)]] });

  assert.equal(json.result, 'refused');
  assert.match(json.reason, new RegExp(`^The overrides of the task take ${OVERRIDES_MOST + 1} characters`));
  assert.equal(fake.of('s3 presign').length, 1);
  assert.deepEqual(fake.of('ecs run-task'), []);
});
