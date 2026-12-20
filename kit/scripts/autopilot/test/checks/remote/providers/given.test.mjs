import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { outcomeOf } from '../../../../checks/remote/verdict.mjs';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { runCloud, world } from '../../../resources/in-cloud/support.mjs';
import { probeProject, restoreWorld } from '../entrypoint/support.mjs';
import { fakeAws, remoteConfig, restoreRunner, runStep, twoCommits, untar } from '../support.mjs';
import { FAKE, fakeProvider, removeFake } from './support.mjs';

let previous = null;

afterEach(() => {
  restoreRunner();
  if (previous) useConfig(previous);
  previous = null;
  restoreWorld();
  removeFake();
});

const ENTRYPOINT_LINE = 'autopilot-entrypoint: the archive holds no folder "api"';

test('a provider gets the name of the run, the packed commit, the command, the environment and the limit', async () => {
  let packed = null;
  const fake = fakeProvider({ run: async ({ archive }) => {
    packed = untar(readFileSync(await archive()));
    return { exitCode: 0, lines: [], readable: true };
  } });
  previous = useConfig(validConfig(remoteConfig(FAKE)));
  const { root, a } = twoCommits();

  await runStep(['pytest -q', a], { root });
  await runStep(['pytest -q', a], { root });

  const [given, next] = fake.given;
  assert.match(given.id, /^autopilot-example-sandbox-[0-9a-f]{12}$/);
  assert.notEqual(given.id, next.id);
  assert.equal(packed.get('api/app.py'), 'A');
  assert.deepEqual([given.family, given.hash, given.command, given.remote], ['autopilot-example-sandbox', a, ['pytest', '-q'], FAKE]);
  assert.deepEqual(given.environment, { AUTOPILOT_CHECK_FOLDER: 'api', AUTOPILOT_LIMIT_SECONDS: '1800', AUTOPILOT_COMMIT: a });
  assert.deepEqual([given.limitMs, given.complete], [30 * 60 * 1000, undefined]);
});

test('a provider gets the command in the wrappers of its steps and of ownTemp', async () => {
  const fake = fakeProvider();
  const { root, commit } = probeProject(['node', 'probe.mjs'], { fields: { ownTemp: true }, remote: { ...FAKE, before: [['node', 'setup.mjs']] } });

  const { json } = await runStep(['probe', commit], { root });

  assert.equal(json.result, 'pass', json.reason);
  const { command } = fake.given[0];
  assert.deepEqual(command.slice(0, 3), ['node', '--input-type=module', '-e']);
  assert.equal(command[5], JSON.stringify({ root: '.', steps: [['node', 'setup.mjs']] }));
  assert.deepEqual(command.slice(-2), ['node', 'probe.mjs']);
  assert.equal(command.filter((word) => word === '--input-type=module').length, 2);
});

test('a run cloud gives a provider the tree of the worktree as it stands and the mark of its outputs, and their lines reach no log', async () => {
  fakeAws();
  const fake = fakeProvider({ run: async ({ environment, archive, complete }) => {
    const marked = [`autopilot-output-${environment.AUTOPILOT_OUTPUT_MARK}:start`, `autopilot-output-${environment.AUTOPILOT_OUTPUT_MARK}:0:fault:missing`];
    const files = untar(readFileSync(await archive()));
    return { exitCode: 0, lines: [files.get('api/app.py'), complete({ lines: marked }) ? 'complete' : 'cut', '', ...marked], readable: true };
  } });
  const { api } = world({ remote: FAKE });

  const ran = await runCloud(['--cwd', api, '--out', 'out.bin', '--', 'pytest', '-q']);

  assert.match(fake.given[0].environment.AUTOPILOT_OUTPUT_MARK, /^[0-9a-f]{32}$/);
  assert.equal(ran.stdout, '$ pytest -q\nuncommitted\ncomplete\n');
  assert.equal(ran.code, 1, ran.stderr.join('\n'));
});

const check = { name: 'pytest -q', run: ['pytest', '-q'] };

const ANSWERS = [
  { name: 'nothing', answer: {}, result: 'refused', reason: 'The provider answered with no end of the run.' },
  { name: 'a code 0 that is a text', answer: { exitCode: '0' }, result: 'refused', reason: 'The provider answered with no end of the run.' },
  { name: 'a code 0 beside a refusal', answer: { exitCode: 0, refused: 'x' }, result: 'refused', reason: 'x' },
  { name: 'a code 0 beside a limit', answer: { exitCode: 0, timedOut: true, ranMs: 5 }, result: 'timedOut' },
  { name: 'a code 122 with a log it could not read', answer: { exitCode: 122, lines: [] }, result: 'refused', reason: 'the container ended with 122 and its log could not be read' },
  { name: 'a code 122 with the line in a log not read to its end', answer: { exitCode: 122, lines: [ENTRYPOINT_LINE], unread: 'x', readable: true }, result: 'fail' },
  { name: 'a code 122 with the line', answer: { exitCode: 122, lines: [ENTRYPOINT_LINE], readable: true }, result: 'refused', reason: ENTRYPOINT_LINE },
];

for (const { name, answer, result, reason } of ANSWERS) {
  test(`a provider that answers ${name} gives ${result}`, () => {
    const outcome = outcomeOf(answer, check, { write: () => {}, refused: (text) => ({ result: 'refused', exitCode: null, reason: text }) });

    assert.deepEqual([outcome.result, outcome.reason], [result, reason]);
  });
}
