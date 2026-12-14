import '../../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { HOME, TEMP } from '../../../../support/sandbox.mjs';
import { readHistory, readState } from '../../../../resources/support.mjs';
import { ENTRY, removeAccounts, restoreRunner, twoCommits } from '../../support.mjs';
import { PROJECT, ranUnder, writeEntry } from './support.mjs';

const dir = process.env.AUTOPILOT_RESOURCES_DIR;
const CPU_PROBLEM = 'must be 256, 512, 1024, 2048, 4096, 8192 or 16384';
const MISSING = (field) => `cloud-accounts.json: main.${field} is missing, and autopilot.config.json has no remote.${field}.`;

const FAULTS = [
  { entry: {}, project: {}, reason: MISSING('cpu') },
  { entry: { cpu: 4096 }, project: {}, reason: MISSING('memory') },
  { entry: { cpu: 3072, memory: 8192 }, project: {}, reason: `cloud-accounts.json: main.cpu ${CPU_PROBLEM}.`, value: 3072 },
  { entry: { cpu: 4096, memory: 4096 }, project: {}, reason: 'cloud-accounts.json: main.memory is not a size Fargate offers with main.cpu.', value: 4096 },
  { entry: { cpu: 4096, memory: 8192 }, project: { cpu: 8192 }, reason: 'cloud-accounts.json: main.memory is not a size Fargate offers with remote.cpu of autopilot.config.json.', value: 8192 },
  { entry: { cpu: 4096, memory: 8192 }, project: { memory: 2048 }, reason: 'autopilot.config.json: remote.memory is not a size Fargate offers with main.cpu of cloud-accounts.json.', value: 2048 },
  { entry: { cpu: 4096, memory: 8192, vcpuAtOnce: 4 }, project: { cpu: 8192, memory: 16384 }, reason: 'cloud-accounts.json: main.vcpuAtOnce must be a number of at least 8, the vCPU of one run.' },
  { entry: { cpu: 4096, memory: 8192, runOn: 'cloud' }, project: {}, reason: 'cloud-accounts.json: main holds a field that is not one of profile, region, cluster, bucket, subnets, securityGroup, executionRole, vcpuAtOnce, cpu, memory.' },
  { entry: { cpu: 4096, memory: 8192, image: 'x:1' }, project: {}, reason: 'cloud-accounts.json: main holds a field that is not one of profile, region, cluster, bucket, subnets, securityGroup, executionRole, vcpuAtOnce, cpu, memory.', value: 'x:1' },
];

afterEach(() => {
  restoreRunner();
  removeAccounts();
});

for (const { entry, project, reason, value } of FAULTS) {
  test(`TC-cloud-settings-override-03 the entry ${JSON.stringify(entry)} under the project ${JSON.stringify(project)} is refused before any call: ${reason}`, async () => {
    writeEntry({ ...ENTRY, ...entry });

    const { code, json, fake } = await ranUnder({ ...PROJECT, ...project }, { root: twoCommits().root });

    assert.deepEqual([code, json.ok, json.result, json.log], [1, false, 'refused', null]);
    assert.equal(json.reason, reason);
    assert.deepEqual(fake.calls, []);
    assert.deepEqual([readState(dir), readHistory(dir)], [[], []]);
    for (const held of [value, HOME, TEMP]) if (held !== undefined) assert.ok(!json.reason.includes(String(held)));
  });
}
