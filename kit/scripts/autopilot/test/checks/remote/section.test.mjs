import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { REMOTE, remoteConfig } from './support.mjs';

const ACCEPTED = [[256, 512], [256, 2048], [1024, 8192], [4096, 30720], [8192, 16384], [8192, 61440], [16384, 122880]];

const without = (field) => {
  const remote = { ...REMOTE };
  delete remote[field];
  return remote;
};

const formLine = (field) => `autopilot.config.json: remote.${field} is missing or not of its form.`;
const CPU_LINE = 'autopilot.config.json: remote.cpu must be 256, 512, 1024, 2048, 4096, 8192 or 16384.';
const MEMORY_LINE = 'autopilot.config.json: remote.memory is not a size Fargate offers with remote.cpu.';
const SECRET_LINE = (field) => `autopilot.config.json: remote.${field} holds a secret: name its environment variable instead.`;

const FAULTS = [
  ...['profile', 'region', 'cluster', 'bucket', 'securityGroup', 'executionRole', 'image'].map((field) => ({ remote: without(field), line: formLine(field) })),
  { remote: { ...REMOTE, subnets: [] }, line: 'autopilot.config.json: remote.subnets must be a list that is not empty.' },
  { remote: { ...REMOTE, subnets: ['subnet-xyz'] }, line: formLine('subnets[0]'), value: 'subnet-xyz' },
  { remote: { ...REMOTE, securityGroup: 'default' }, line: formLine('securityGroup'), value: 'default' },
  { remote: { ...REMOTE, executionRole: 'autopilot-check-execution' }, line: formLine('executionRole'), value: 'autopilot-check-execution' },
  { remote: { ...REMOTE, image: '123456789012.dkr.ecr.us-east-1.amazonaws.com/autopilot/example-sandbox' }, line: formLine('image'), value: '123456789012.dkr.ecr.us-east-1.amazonaws.com/autopilot/example-sandbox' },
  { remote: { ...REMOTE, cpu: 3072 }, line: CPU_LINE, value: 3072 },
  { remote: { ...REMOTE, cpu: '4096' }, line: CPU_LINE, value: '4096' },
  { remote: without('cpu'), line: CPU_LINE },
  ...[[4096, 4096], [4096, 31744], [256, 1536], [8192, 18432], [16384, 24576]].map(([cpu, memory]) => ({ remote: { ...REMOTE, cpu, memory }, line: MEMORY_LINE, value: memory })),
  { remote: { ...REMOTE, vpc: 'vpc-0123456789abcdef0' }, line: 'autopilot.config.json: remote.vpc is not a field.', value: 'vpc-0123456789abcdef0' },
  { remote: { ...REMOTE, accessKey: 'AKIAFAKEKEYID0000000' }, line: SECRET_LINE('accessKey'), value: 'AKIAFAKEKEYID0000000' },
  { remote: { ...REMOTE, secretAccessKey: 'fakeSecretAccessKey000000000000000000000' }, line: SECRET_LINE('secretAccessKey'), value: 'fakeSecretAccessKey000000000000000000000' },
];

const CAPACITY_LINE = 'autopilot.config.json: remote.vcpuAtOnce must be a number of at least 4, the vCPU of one run.';

function refusal(remote) {
  try {
    validConfig({ ...sandboxConfig(), remote });
  } catch (error) {
    assert.ok(error instanceof ConfigError, `not a ConfigError: ${error.message}`);
    return error.message;
  }
  return assert.fail('the section was accepted');
}

test('TC-remote-check-01 the remote section is read with its ten fields, and a config without it reads remote as null and the rest the same', () => {
  const withRemote = validConfig(remoteConfig());
  assert.deepEqual(withRemote.remote, REMOTE);
  assert.equal(Object.keys(withRemote.remote).length, 10);
  assert.equal(withRemote.remote.cpu, 4096);
  assert.equal(withRemote.remote.memory, 8192);
  const plain = validConfig(sandboxConfig());
  assert.equal(plain.remote, null);
  const { remote: read, ...rest } = withRemote;
  const { remote: none, ...plainRest } = plain;
  assert.deepEqual(rest, plainRest);
});

test('TC-remote-check-01 every cpu and memory pair Fargate offers is accepted', () => {
  for (const [cpu, memory] of ACCEPTED) {
    const read = validConfig(remoteConfig({ ...REMOTE, cpu, memory })).remote;
    assert.deepEqual([read.cpu, read.memory], [cpu, memory]);
  }
});

test('TC-cloud-places-02 vcpuAtOnce is read when it has room for one run and refused below that', () => {
  for (const vcpuAtOnce of [4, 24]) assert.deepEqual(validConfig(remoteConfig({ ...REMOTE, vcpuAtOnce })).remote, { ...REMOTE, vcpuAtOnce });
  for (const vcpuAtOnce of [3, 0, '24', null]) assert.equal(refusal({ ...REMOTE, vcpuAtOnce }), CAPACITY_LINE);
});

test('TC-remote-check-02 a section with one fault is refused with the line that names the field and never the value', () => {
  for (const { remote, line, value } of FAULTS) {
    const message = refusal(remote);
    assert.equal(message, line);
    if (value === undefined) continue;
    assert.ok(!message.includes(JSON.stringify(value)), `${message} holds ${JSON.stringify(value)}`);
    if (typeof value === 'string' && !/^\d+$/.test(value)) assert.ok(!message.includes(value), `${message} holds ${value}`);
  }
});
