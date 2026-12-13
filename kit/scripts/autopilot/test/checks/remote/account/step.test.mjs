import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { CLOUD } from '../../../resources/cloud/support.mjs';
import { readState } from '../../../resources/support.mjs';
import { ENTRY, REMOTE, SHORT, fakeAws, remoteConfig, removeAccounts, restoreRunner, runStep, started, twoCommits } from '../support.mjs';
import { callsOf, writeBoth } from './support.mjs';

const IMAGE = '123456789012.dkr.ecr.us-east-1.amazonaws.com/autopilot/example-sandbox:1';

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
  removeAccounts();
});

/** Runs `pytest -q` of the repository at `root` under `remote`; answers the step's line, its `aws` and the places at `run-task`. */
async function ranWith(remote, root) {
  useConfig(validConfig(remoteConfig(remote)));
  let held = [];
  const fake = fakeAws({ script: { 'ecs run-task': () => {
    held = readState(process.env.AUTOPILOT_RESOURCES_DIR);
    return started();
  } } });
  const { code, json } = await runStep(['pytest -q'], { root });
  return { code, json, fake, held };
}

for (const { name, capacity } of [{ name: 'with vcpuAtOnce 24', capacity: { vcpuAtOnce: 24 } }, { name: 'without vcpuAtOnce', capacity: {} }]) {
  test(`TC-cloud-names-outside-git-01 the step makes the calls and takes the place of the complete section from an entry ${name}`, async () => {
    previous = useConfig(null);
    const { root } = twoCommits();
    writeBoth(capacity);

    const complete = await ranWith({ ...REMOTE, ...capacity }, root);
    const short = await ranWith(SHORT, root);

    assert.deepEqual([short.code, short.json.result], [0, 'pass']);
    assert.deepEqual(callsOf(short.fake), callsOf(complete.fake));
    for (const { args } of short.fake.calls) assert.ok(args.join(' ').includes('--profile autopilot --region us-east-1'), args.join(' '));
    const [{ args }] = short.fake.of('ecs run-task');
    assert.equal(args[args.indexOf('--cluster') + 1], 'autopilot-checks');
    assert.equal(short.fake.registered[0].containerDefinitions[0].image, IMAGE);
    const [place] = short.held;
    assert.equal(place.resource, CLOUD);
    assert.deepEqual(['capacity' in place, place.capacity], ['vcpuAtOnce' in capacity, capacity.vcpuAtOnce]);
  });
}

test('TC-cloud-names-outside-git-01 a role of the Chinese partition gives a registry that ends in .cn', async () => {
  previous = useConfig(null);
  writeBoth({ executionRole: ENTRY.executionRole.replace('arn:aws:', 'arn:aws-cn:'), region: 'cn-north-1' });

  const { json, fake } = await ranWith(SHORT, twoCommits().root);

  assert.equal(json.result, 'pass');
  assert.equal(fake.registered[0].containerDefinitions[0].image, '123456789012.dkr.ecr.cn-north-1.amazonaws.com.cn/autopilot/example-sandbox:1');
});
