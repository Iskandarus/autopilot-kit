import '../../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { CLOUD } from '../../../../resources/cloud/support.mjs';
import { REMOTE, removeAccounts, restoreRunner, twoCommits } from '../../support.mjs';
import { HIDDEN } from '../hidden.mjs';
import { callsOf, namesIn } from '../support.mjs';
import { PROJECT, SIZED, ranUnder, writeEntry } from './support.mjs';

afterEach(() => {
  restoreRunner();
  removeAccounts();
});

const EXAMPLES = [
  { adds: {}, cpu: 4096, memory: 8192, vcpu: 4 },
  { adds: { cpu: 8192, memory: 16384 }, cpu: 8192, memory: 16384, vcpu: 8 },
  { adds: { cpu: 2048 }, cpu: 2048, memory: 8192, vcpu: 2 },
  { adds: { memory: 16384 }, cpu: 4096, memory: 16384, vcpu: 4 },
  { adds: { cpu: 4096, memory: 8192 }, entry: { cpu: 3072, memory: 1 }, cpu: 4096, memory: 8192, vcpu: 4 },
];

for (const { adds, entry = {}, cpu, memory, vcpu } of EXAMPLES) {
  test(`TC-cloud-settings-override-01 the project adding ${JSON.stringify(adds)} runs ${cpu} / ${memory} with the rest of the entry`, async () => {
    const { root } = twoCommits();
    writeEntry({ ...SIZED, vcpuAtOnce: 24, ...entry });
    const complete = await ranUnder({ ...REMOTE, vcpuAtOnce: 24, cpu, memory }, { root });

    const layered = await ranUnder({ ...PROJECT, ...adds }, { root });

    assert.deepEqual([layered.code, layered.json.result], [0, 'pass']);
    assert.deepEqual(callsOf(layered.fake), callsOf(complete.fake));
    const [definition] = layered.fake.registered;
    assert.deepEqual([definition.cpu, definition.memory], [String(cpu), String(memory)]);
    const [place] = layered.held;
    assert.deepEqual([place.resource, place.vcpu, place.capacity], [CLOUD, vcpu, 24]);
  });
}

test('TC-cloud-settings-override-05 the names are hidden in a refusal while the project overrides both sizes', async () => {
  const { script, reason } = HIDDEN.find(({ name }) => name === 'a role that may not be passed');
  writeEntry(SIZED);

  const { json, stdout, stderr } = await ranUnder({ ...PROJECT, cpu: 8192, memory: 16384 }, { script, root: twoCommits().root });

  assert.equal(json.reason, reason);
  assert.deepEqual([namesIn(stdout + stderr), namesIn(readFileSync(json.log, 'utf8'))], [[], []]);
});
