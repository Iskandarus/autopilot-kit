import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOn, useConfig } from '../../../../config/active.mjs';
import { ConfigError, validConfig } from '../../../../config/load.mjs';
import { ENTRY, REMOTE, SHORT, remoteConfig } from '../support.mjs';

const REGISTRY = '123456789012.dkr.ecr.us-east-1.amazonaws.com/autopilot/example-sandbox';
const formLine = (field) => `autopilot.config.json: remote.${field} is missing or not of its form.`;
const REGISTRY_LINE = 'autopilot.config.json: remote.image must be a repository and a tag with no registry when remote.account is set.';

const { image, ...noImage } = SHORT;

const FAULTS = [
  ...Object.entries({ ...ENTRY, vcpuAtOnce: 24 }).map(([field, value]) => ({ remote: { ...SHORT, [field]: value }, line: `autopilot.config.json: remote.${field} is not used with remote.account.`, value })),
  ...[`${REGISTRY}:1`, REGISTRY, 'registry.example.test/autopilot/example-sandbox:1'].map((value) => ({ remote: { ...SHORT, image: value }, line: REGISTRY_LINE, value })),
  ...['autopilot/example-sandbox', 'localhost:5000/example:1', '', '123456789012/example:1', 'autopilot/123456789012:1', '123456789012.dkr.ecr.us-east-1.amazonaws.com:1'].map((value) => ({ remote: { ...SHORT, image: value }, line: formLine('image'), value })),
  { remote: noImage, line: formLine('image') },
  ...['123456789012', 'my-123456789012', 'Main', '', null].map((value) => ({ remote: { ...SHORT, account: value }, line: formLine('account'), value })),
  { remote: { ...SHORT, vpc: 'vpc-0123456789abcdef0' }, line: 'autopilot.config.json: remote.vpc is not a field.', value: 'vpc-0123456789abcdef0' },
  { remote: { ...SHORT, accessKey: 'AKIAFAKEKEYID0000000' }, line: 'autopilot.config.json: remote.accessKey holds a secret: name its environment variable instead.', value: 'AKIAFAKEKEYID0000000' },
  { remote: { ...SHORT, cpu: 3072 }, line: 'autopilot.config.json: remote.cpu must be 256, 512, 1024, 2048, 4096, 8192 or 16384.' },
  { remote: { ...SHORT, memory: 4096 }, line: 'autopilot.config.json: remote.memory is not a size Fargate offers with remote.cpu.' },
];

test('TC-cloud-names-outside-git-02 the short form is read as it stands with no file on the machine, and its mode is hybrid', () => {
  const read = validConfig(remoteConfig(SHORT));
  assert.deepEqual(read.remote, SHORT);
  const previous = useConfig(read);
  try {
    assert.equal(runOn(), 'hybrid');
  } finally {
    useConfig(previous);
  }
  for (const image of [`autopilot/example-sandbox@sha256:${'a'.repeat(64)}`, 'autopilot/example:202612131200']) {
    const other = { ...SHORT, image };
    assert.deepEqual(validConfig(remoteConfig(other)).remote, other);
  }
});

test('TC-cloud-names-outside-git-02 the complete section reads as before, with and without vcpuAtOnce', () => {
  for (const remote of [REMOTE, { ...REMOTE, vcpuAtOnce: 24 }]) assert.deepEqual(validConfig(remoteConfig(remote)).remote, remote);
});

for (const { remote, line, value } of FAULTS) {
  test(`TC-cloud-names-outside-git-02 a short form with ${JSON.stringify(value) ?? 'one field at fault'} is refused: ${line}`, () => {
    assert.throws(() => validConfig(remoteConfig(remote)), (error) => {
      assert.ok(error instanceof ConfigError);
      assert.equal(error.message, line);
      for (const held of [value].flat()) if (typeof held === 'string' && held !== '') assert.ok(!error.message.replace('autopilot.config.json', '').includes(held));
      return true;
    });
  });
}
