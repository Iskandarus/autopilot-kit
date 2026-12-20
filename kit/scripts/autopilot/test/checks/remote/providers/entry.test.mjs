import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { finishedRuns, runCloud, world as cloudRepository } from '../../../resources/in-cloud/support.mjs';
import { readHistory } from '../../../resources/support.mjs';
import { HOLDER } from '../../../steps/ready/support.mjs';
import { NODE_TEST, PYTEST } from '../../../steps/remote-gates/support.mjs';
import { modeWorld } from '../../../steps/run-on/support.mjs';
import { ENTRY, SHORT, fakeAws, remoteConfig, removeAccounts, restoreRunner, runStep, writeAccounts } from '../support.mjs';
import { FAKE, FAKE_PLACE, fakeProvider, removeFake } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const OTHER_ENTRY = 'cloud-accounts.json: main.provider is not the remote.provider of autopilot.config.json.';
const { provider, ...fields } = FAKE;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
  removeFake();
  removeAccounts();
  restoreRunner();
});

/** The world of the gates in the mode `runOn` whose section is `remote`, with `entry` as the entry `main` of the machine's file. */
async function worldOf(runOn, remote, entry) {
  writeAccounts({ main: entry });
  world = await modeWorld({ runOn, change: (raw) => { raw.remote = { ...remote }; } });
  return world;
}

const cloudLines = () => readHistory(world.queued.dir).filter(({ resource }) => resource.startsWith('cloud:'));

for (const { name, remote, entry } of [
  { name: 'an AWS entry under a section of another provider', remote: { provider, account: 'main' }, entry: ENTRY },
  { name: 'an entry that names "aws" under a section of another provider', remote: { provider, account: 'main' }, entry: { provider: 'aws', ...ENTRY } },
  { name: 'an entry of another provider under a section with none', remote: SHORT, entry: FAKE },
  { name: 'an entry of a provider nobody knows', remote: SHORT, entry: { ...ENTRY, provider: 'gcp' } },
]) {
  test(`TC-check-providers-03 checks N in hybrid runs here and says why on ${name}`, async () => {
    const fake = fakeProvider();
    await worldOf('hybrid', remote, entry);

    const result = await world.checks();

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [], fellBack: [{ check: PYTEST, reason: OTHER_ENTRY }] });
    assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
    assert.deepEqual([fake.calls, world.fake.calls, cloudLines()], [[], [], []]);
  });

  test(`TC-check-providers-03 checks N in cloud ends with the reason on ${name}`, async () => {
    const fake = fakeProvider();
    await worldOf('cloud', remote, entry);

    const result = await world.checks();

    assert.equal(result.ok, false);
    assert.ok(result.reason.includes(`The cloud gave no verdict on ${PYTEST}: ${OTHER_ENTRY}`), result.reason);
    assert.equal(result.remote.noVerdict.reason, OTHER_ENTRY);
    assert.deepEqual(world.localRuns(), []);
    assert.deepEqual([fake.calls, world.fake.calls, cloudLines()], [[], [], []]);
  });
}

test('an entry of the section\'s own provider gives the run its fields, and the names it holds are hidden', async () => {
  const fake = fakeProvider({ dir: () => world.queued.dir, run: { refused: 'box did not answer' } });
  await worldOf('cloud', { provider, account: 'main' }, FAKE);

  const result = await world.checks();

  assert.equal(result.remote.noVerdict.reason, '<host> did not answer');
  assert.deepEqual(fake.given[0].remote, FAKE);
  assert.equal(fake.given[0].remote.host, fields.host);
  assert.deepEqual(cloudLines().map(({ resource }) => resource).filter((resource) => resource !== FAKE_PLACE), []);
});

/** What the step's line, the last line of a `run cloud` and the two lines of the history say of the `capacity` a provider answers with the entry of the machine's file. */
async function shownCapacity(capacity) {
  writeAccounts({ main: FAKE });
  fakeAws();
  fakeProvider({ run: { exitCode: 0, lines: [], readable: true, capacity } });
  const remote = { provider, account: 'main' };
  const { root, api } = cloudRepository({ remote });
  const before = finishedRuns().length;
  const previous = useConfig(validConfig(remoteConfig(remote)));
  try {
    const { json } = await runStep(['pytest -q'], { root });
    const { last } = await runCloud(['--cwd', api, '--', 'pytest', '-q']);
    return { json: json.capacity, last: last.match(/\(\d+ s(?: on (.*))?, log /)[1], history: finishedRuns().slice(before).map((line) => line.capacity) };
  } finally {
    useConfig(previous);
  }
}

for (const capacity of ['spot of box', 'found\nspot of box']) {
  test(`the capacity ${JSON.stringify(capacity)} is one line with the names of the entry hidden in every output`, async () => {
    assert.deepEqual(await shownCapacity(capacity), { json: 'spot of <host>', last: 'spot of <host>', history: ['spot of <host>', 'spot of <host>'] });
  });
}

test('a capacity that is no text is left out of every output', async () => {
  for (const capacity of [7, ['box'], { name: 'box' }, '']) {
    assert.deepEqual(await shownCapacity(capacity), { json: null, last: undefined, history: [undefined, undefined] });
  }
});
