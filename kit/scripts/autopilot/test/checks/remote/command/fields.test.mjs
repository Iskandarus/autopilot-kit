import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ConfigError, validConfig } from '../../../../config/load.mjs';
import { fakeProvider, removeFake } from '../providers/support.mjs';
import { remoteConfig, removeAccounts, writeAccounts } from '../support.mjs';
import { COMMAND, ended, probed, restoreWorld } from './support.mjs';

afterEach(() => {
  restoreWorld();
  removeFake();
  removeAccounts();
});

const { run, ...noRun } = COMMAND;
const RENTED = { provider: 'command', account: 'rented' };
const RUN_LINE = 'remote.run must be a list that is not empty.';

const FAULTS = [
  { name: 'no run', remote: noRun, line: RUN_LINE },
  { name: 'an empty run', remote: { ...COMMAND, run: [] }, line: RUN_LINE },
  { name: 'a run that is a text', remote: { ...COMMAND, run: 'node x' }, line: RUN_LINE },
  { name: 'an empty word in run', remote: { ...COMMAND, run: ['node', ''] }, line: 'remote.run[1] is missing or not of its form.' },
  { name: 'cpu 0', remote: { ...COMMAND, cpu: 0 }, line: 'remote.cpu must be a whole number above 0.' },
  { name: 'run beside account', remote: { ...COMMAND, account: 'rented' }, line: 'remote.run is not used with remote.account.' },
  { name: 'vcpuAtOnce under one run', remote: { ...COMMAND, vcpuAtOnce: 4 }, line: 'remote.vcpuAtOnce must be a number of at least 8, the vCPU of one run.' },
  { name: 'an image with a space', remote: { ...COMMAND, image: 'a b' }, line: 'remote.image is missing or not of its form.' },
];

function refusal(remote) {
  try {
    validConfig(remoteConfig(remote));
  } catch (error) {
    assert.ok(error instanceof ConfigError, error.stack);
    return error.message;
  }
  return assert.fail('the section was accepted');
}

for (const { name, remote, line } of FAULTS) {
  test(`TC-own-cloud-script-06 a section with ${name} is refused: ${line}`, () => {
    assert.equal(refusal(remote), `autopilot.config.json: ${line}`);
  });
}

test('TC-own-cloud-script-06 host is refused as a field of another provider', () => {
  fakeProvider();

  assert.match(refusal({ ...COMMAND, host: 'box' }), /^autopilot\.config\.json: remote\.host is a field of the provider "\w+", not of "command"\.$/);
});

test('TC-own-cloud-script-06 a section with no image and with any whole size is read as it is', () => {
  for (const remote of [COMMAND, { ...COMMAND, cpu: 6144, memory: 10000 }, { ...COMMAND, image: 'example/checks:1', vcpuAtOnce: 16 }, RENTED]) {
    assert.deepEqual(validConfig(remoteConfig(remote)).remote, remote);
  }
});

test('TC-own-cloud-script-06 with the account rented the place is cloud:command/rented and the script is the one of the entry', async () => {
  writeAccounts({ rented: COMMAND });

  const { calls: [{ places, args, env }] } = await probed({ remote: RENTED, answers: { run: () => ended(0) } });

  assert.deepEqual(places.map(({ resource, vcpu }) => [resource, vcpu]), [['cloud:command/rented', 8]]);
  assert.deepEqual([args[0], env.AUTOPILOT_IMAGE], [run[1], undefined]);
});

test('an entry with no run is refused with its field and starts nothing', async () => {
  writeAccounts({ rented: noRun });

  const { json, calls } = await probed({ remote: RENTED, answers: {} });

  assert.deepEqual([json.result, json.reason, calls], ['refused', 'cloud-accounts.json: rented.run must be a list that is not empty.', []]);
});

test('the values among the words of an entry are hidden in the log and the reason, its short and plain words are not', async () => {
  writeAccounts({ rented: { ...COMMAND, run: [...run, '--project=rented-project-7', '--zone', 'eu-west-1b', '--kind', 'big'] } });
  const output = 'node: zone eu-west-1b of rented-project-7 has no big machine for tools\\cloud-check.mjs\n';

  const { json, log } = await probed({ remote: RENTED, answers: { run: () => ended(1, output) } });

  const shown = 'node: zone <run> of <run> has no big machine for <run>';
  assert.equal(json.reason, `the script ended with 1 before the check started: ${shown}`);
  assert.ok(log.includes(`\n${shown}\n`), log);
});
