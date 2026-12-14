import { HOME, TEMP } from '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { readHistory, readState } from '../../../resources/support.mjs';
import { ENTRY, SHORT, fakeAws, remoteConfig, removeAccounts, restoreRunner, runStep, twoCommits, writeAccounts } from '../support.mjs';
import { OTHER, namesIn } from './support.mjs';

const dir = process.env.AUTOPILOT_RESOURCES_DIR;
const withMain = (fields) => ({ main: { ...ENTRY, ...fields } });
const { profile, ...noProfile } = ENTRY;

const FAULTS = [
  { name: 'no file', reason: "the file is missing in the folder of the machine's shared files." },
  { name: 'a folder of its name', prepare: () => mkdirSync(join(dir, 'cloud-accounts.json'), { recursive: true }), reason: 'the file could not be read (EISDIR).' },
  { name: 'a text cut short', file: '{"main": {', reason: 'the file is not valid JSON.' },
  { name: 'a text cut short after a byte order mark', file: '\uFEFF{"main": {', reason: 'the file is not valid JSON.' },
  { name: 'a list', file: '[]', reason: 'the file must be an object.' },
  { name: 'no entry main', file: { other: OTHER }, reason: 'it has no entry main, which remote.account names.' },
  { name: 'no own entry constructor', account: 'constructor', file: { other: OTHER }, reason: 'it has no entry constructor, which remote.account names.' },
  { name: 'an entry that is a list', file: { main: [ENTRY] }, reason: 'main must be an object.' },
  { name: 'an entry with no profile', file: { main: noProfile }, reason: 'main.profile is missing or not of its form.' },
  { name: 'a securityGroup of another form', file: withMain({ securityGroup: 'default' }), reason: 'main.securityGroup is missing or not of its form.', value: 'default' },
  { name: 'no subnet', file: withMain({ subnets: [] }), reason: 'main.subnets must be a list that is not empty.' },
  { name: 'a vcpuAtOnce below one run', file: withMain({ vcpuAtOnce: 2 }), reason: 'main.vcpuAtOnce must be a number of at least 4, the vCPU of one run.' },
  { name: 'a name of the account as a key', file: withMain({ 'subnet-0a1b2c3d4e5f60718': true }), reason: 'main holds a field that is not one of profile, region, cluster, bucket, subnets, securityGroup, executionRole, vcpuAtOnce, cpu, memory.' },
];

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
  removeAccounts();
});

for (const { name, file, prepare, account = 'main', reason, value } of FAULTS) {
  test(`TC-cloud-names-outside-git-03 the step answers refused on ${name}, naming the file and no value, before any call`, async () => {
    previous = useConfig(validConfig(remoteConfig({ ...SHORT, account })));
    if (file) writeAccounts(file);
    prepare?.();
    const fake = fakeAws();

    const { code, stdout, stderr, json } = await runStep(['pytest -q'], { root: twoCommits().root });

    assert.deepEqual([code, json.ok, json.result, json.check, json.log], [1, false, 'refused', 'pytest -q', null]);
    assert.equal(json.reason, `cloud-accounts.json: ${reason}`);
    assert.deepEqual(fake.calls, []);
    assert.deepEqual([readState(dir), readHistory(dir)], [[], []]);
    assert.deepEqual(namesIn(stdout + stderr), []);
    for (const held of [value, HOME, TEMP]) if (held) assert.ok(!json.reason.includes(held));
  });
}

test('TC-cloud-names-outside-git-03 the step runs the check with a file that begins with a byte order mark', async () => {
  previous = useConfig(validConfig(remoteConfig(SHORT)));
  writeAccounts(`\uFEFF${JSON.stringify(withMain({}))}`);
  fakeAws();

  const { code, json } = await runStep(['pytest -q'], { root: twoCommits().root });

  assert.deepEqual([code, json.result, json.reason], [0, 'pass', undefined]);
});
