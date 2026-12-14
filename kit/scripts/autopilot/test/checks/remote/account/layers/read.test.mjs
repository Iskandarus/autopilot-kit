import '../../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOn, useConfig } from '../../../../../config/active.mjs';
import { ConfigError, validConfig } from '../../../../../config/load.mjs';
import { REMOTE, remoteConfig } from '../../support.mjs';
import { PROJECT } from './support.mjs';

const CPU_LINE = 'autopilot.config.json: remote.cpu must be 256, 512, 1024, 2048, 4096, 8192 or 16384.';
const WITH_CPU_LINE = 'autopilot.config.json: remote.memory is not a size Fargate offers with remote.cpu.';

const ACCEPTED = [PROJECT, { ...PROJECT, cpu: 8192 }, { ...PROJECT, memory: 16384 }];

for (const remote of ACCEPTED) {
  test(`TC-cloud-settings-override-02 ${JSON.stringify(remote)} is read as written, and its mode is hybrid`, () => {
    const read = validConfig(remoteConfig(remote));
    assert.deepEqual(read.remote, remote);
    const previous = useConfig(read);
    try {
      assert.equal(runOn(), 'hybrid');
    } finally {
      useConfig(previous);
    }
  });
}

const REFUSED = [
  { remote: { ...PROJECT, memory: 3000 }, line: 'autopilot.config.json: remote.memory is not a size Fargate offers.', value: 3000 },
  { remote: { ...PROJECT, cpu: 3072 }, line: CPU_LINE, value: 3072 },
  { remote: { ...PROJECT, cpu: null }, line: CPU_LINE },
  { remote: { ...PROJECT, memory: null }, line: 'autopilot.config.json: remote.memory is not a size Fargate offers.' },
  { remote: { ...PROJECT, bucket: 'autopilot-checks' }, line: 'autopilot.config.json: remote.bucket is not used with remote.account.', value: 'autopilot-checks' },
  { remote: { ...PROJECT, vcpuAtOnce: 24 }, line: 'autopilot.config.json: remote.vcpuAtOnce is not used with remote.account.', value: 24 },
  { remote: { ...PROJECT, cpu: 4096, memory: 4096 }, line: WITH_CPU_LINE, value: 4096 },
];

for (const { remote, line, value } of REFUSED) {
  test(`TC-cloud-settings-override-02 ${JSON.stringify(remote)} is refused with its line and no value`, () => {
    assert.throws(() => validConfig(remoteConfig(remote)), (error) => {
      assert.ok(error instanceof ConfigError);
      assert.equal(error.message, line);
      if (typeof value === 'string') assert.ok(!error.message.replace('autopilot.config.json', '').includes(value));
      return true;
    });
  });
}

for (const field of ['cpu', 'memory']) {
  test(`TC-cloud-settings-override-02 the complete section without ${field} is refused with the line of before`, () => {
    const { [field]: left, ...remote } = REMOTE;
    assert.throws(() => validConfig(remoteConfig(remote)), { message: field === 'cpu' ? CPU_LINE : WITH_CPU_LINE });
  });
}
