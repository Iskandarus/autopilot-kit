import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { providers } from '../../../../checks/remote/providers.mjs';
import { ConfigError, validConfig } from '../../../../config/load.mjs';
import { REMOTE, SHORT, remoteConfig } from '../support.mjs';
import { FAKE, fakeProvider, removeFake } from './support.mjs';

beforeEach(() => fakeProvider());
afterEach(removeFake);

function refusal(remote) {
  try {
    validConfig(remoteConfig(remote));
  } catch (error) {
    assert.ok(error instanceof ConfigError, error.stack);
    return error.message;
  }
  return assert.fail('the section was accepted');
}

for (const provider of ['gcp', '', 7, null, 'constructor']) {
  test(`TC-check-providers-02 the provider ${JSON.stringify(provider)} is refused with the known ones named`, () => {
    for (const section of [REMOTE, SHORT]) {
      const line = refusal({ ...section, provider });

      assert.ok(line.startsWith('autopilot.config.json: remote.provider must be '), line);
      assert.ok(line.includes('"aws"'), line);
      if (typeof provider === 'string' && provider) assert.ok(!line.includes(provider), line);
    }
  });
}

test('TC-check-providers-02 with the kit\'s own registry the line names the providers of the kit alone', () => {
  removeFake();

  const line = refusal({ ...REMOTE, provider: 'fake' });
  assert.deepEqual(line.match(/"\w+"/g), [...providers.keys()].map((name) => `"${name}"`));
  assert.ok(line.startsWith('autopilot.config.json: remote.provider must be "aws"') && !line.includes('fake'), line);
});

const { image, ...noImage } = REMOTE;
const HOST_LINE = 'autopilot.config.json: remote.host is a field of the provider "fake", not of "aws".';

const FAULTS = [
  { name: 'host with no provider', remote: { ...REMOTE, host: 'box' }, line: HOST_LINE },
  { name: 'host with no provider in the short form', remote: { ...SHORT, host: 'box' }, line: HOST_LINE },
  { name: 'host with the provider "aws"', remote: { ...REMOTE, provider: 'aws', host: 'box' }, line: HOST_LINE },
  { name: 'cluster with the provider "fake"', remote: { ...FAKE, cluster: REMOTE.cluster }, line: 'autopilot.config.json: remote.cluster is a field of the provider "aws", not of "fake".' },
  { name: 'vpc', remote: { ...REMOTE, vpc: 'vpc-0123456789abcdef0' }, line: 'autopilot.config.json: remote.vpc is not a field.' },
  { name: 'vpc with the provider "fake"', remote: { ...FAKE, vpc: 'vpc-0123456789abcdef0' }, line: 'autopilot.config.json: remote.vpc is not a field.' },
  { name: 'accessKey', remote: { ...REMOTE, accessKey: 'AKIAFAKEKEYID0000000' }, line: 'autopilot.config.json: remote.accessKey holds a secret: name its environment variable instead.' },
  { name: 'no image on AWS', remote: noImage, line: 'autopilot.config.json: remote.image is missing or not of its form.' },
  { name: 'host beside account', remote: { ...FAKE, account: 'main' }, line: 'autopilot.config.json: remote.host is not used with remote.account.' },
  { name: 'a cpu the provider does not take', remote: { ...FAKE, cpu: 0 }, line: 'autopilot.config.json: remote.cpu must be a whole number above 0.' },
];

for (const { name, remote, line } of FAULTS) {
  test(`TC-check-providers-02 a section with ${name} is refused: ${line}`, () => {
    assert.equal(refusal(remote), line);
  });
}

test('a section of another provider is read with the fields and sizes of that provider', () => {
  for (const remote of [FAKE, { ...FAKE, cpu: 6144, memory: 10000, vcpuAtOnce: 6, before: [['node', 'setup.mjs']] }, { provider: 'fake', account: 'main' }]) {
    assert.deepEqual(validConfig(remoteConfig(remote)).remote, remote);
  }
});
