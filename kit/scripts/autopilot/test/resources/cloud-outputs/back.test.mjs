import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { finishedRuns, gitState, runCloud, tempLeft, world } from '../in-cloud/support.mjs';
import { readHistory, readState } from '../support.mjs';
import { GENERATOR, logOf, overrideOf, runOut, textAt } from './support.mjs';

afterEach(() => restoreRunner());

const MADE = "console.log('made');\nwrite('boards/landmarks.json', Buffer.from([0x00, 0xff, 0x0d, 0x0a, 0x7b, 0x7d]));";
const OVERRIDES_MOST = 8192;

test('TC-cloud-run-outputs-01 a passed run writes the file it made byte for byte at its path of the worktree, and no marked line is seen', async () => {
  const { root, api } = world();
  const { head, index } = gitState(root);
  const dir = process.env.AUTOPILOT_RESOURCES_DIR;

  const ended = await runOut(api, ['boards/landmarks.json'], MADE);

  assert.equal(ended.code, 0, ended.stderr.join('\n'));
  assert.deepEqual([...readFileSync(join(api, 'boards', 'landmarks.json'))], [0x00, 0xff, 0x0d, 0x0a, 0x7b, 0x7d]);
  assert.deepEqual(readdirSync(join(api, 'boards')), ['landmarks.json']);
  assert.equal(ended.stderr.at(-2), 'resources run: brought back api/boards/landmarks.json (6 bytes)');
  assert.match(ended.last, /^resources run: passed in the cloud \(\d+ s on FARGATE_SPOT, log .+\)$/);
  assert.ok(ended.ran.lines.some((line) => line.startsWith('autopilot-output-')));
  for (const text of [ended.stdout, logOf(ended)]) {
    assert.ok(text.includes('made\n'), text);
    assert.equal(text.includes('autopilot-output-'), false, text);
  }
  assert.deepEqual([gitState(root).head, gitState(root).index], [head, index]);
  assert.deepEqual(ended.startedHere, []);
  assert.deepEqual(readState(dir), []);
  assert.ok(readHistory(dir).every(({ resource }) => resource.startsWith('cloud:')));
  assert.deepEqual(tempLeft(), []);
});

test('TC-cloud-run-outputs-01 a file of 1 MiB comes back whole behind a last line of the command with no end', async () => {
  const { api } = world();

  const ended = await runOut(api, ['big.bin', 'empty.txt'], "write('big.bin', Buffer.alloc(1048576, 'autopilot'));\nwrite('empty.txt', '');\nprocess.stdout.write('no end');");

  assert.equal(ended.code, 0, ended.stderr.join('\n'));
  assert.deepEqual(readFileSync(join(api, 'big.bin')), Buffer.alloc(1048576, 'autopilot'));
  assert.equal(textAt(join(api, 'empty.txt')), '');
  assert.ok(ended.stdout.includes('no end\n'), ended.stdout);
  assert.equal(ended.stdout.includes('autopilot-output-'), false);
});

const DRIVER_LINE = 16384;
const cutByDriver = (lines) => lines.flatMap((line) => line.match(new RegExp(`.{1,${DRIVER_LINE}}`, 'g')) ?? ['']);

for (const { name, end, shown } of [
  { name: 'with no line end that the log driver cuts', end: 'x'.repeat(DRIVER_LINE - 20), shown: `${'x'.repeat(DRIVER_LINE - 20)}\n` },
  { name: 'with a line end', end: 'whole\n', shown: 'whole\n' },
  { name: 'that is empty', end: 'whole\n\n', shown: 'whole\n\n' },
]) {
  test(`an output comes back behind a last line of the command ${name}, and the log holds that line alone`, async () => {
    const { api } = world();

    const ended = await runOut(api, ['out.txt'], `write('out.txt', 'real');\nprocess.stdout.write(${JSON.stringify(end)});`, { logOf: cutByDriver });

    assert.equal(ended.code, 0, ended.stderr.join('\n'));
    assert.equal(textAt(join(api, 'out.txt')), 'real');
    assert.ok(ended.stdout.endsWith(`\n${shown}`), ended.stdout.slice(-200));
    assert.equal(ended.stdout.includes('autopilot-output-'), false);
  });
}

test('TC-cloud-run-outputs-06 ten long outputs fit the overrides of the task, and the command keeps its name in the log and the history', async () => {
  const { api } = world();
  const outs = Array.from({ length: 10 }, (_, index) => `${index}`.padEnd(200, 'x'));
  const clock = fakeClock();
  fakeAws({ clock });
  await runCloud(['--cwd', api, '--', ...GENERATOR], { clock });
  const { kind } = finishedRuns().at(-1);

  const fake = fakeAws({ clock });
  const ended = await runCloud(['--cwd', api, ...outs.flatMap((out) => ['--out', out]), '--', ...GENERATOR], { clock });

  const [runTask] = fake.of('ecs run-task');
  assert.ok(runTask, ended.stderr.join('\n'));
  assert.ok(JSON.stringify(runTask.parameters[1]).length <= OVERRIDES_MOST);
  const { command } = overrideOf(fake);
  assert.deepEqual(command.slice(0, 3), ['node', '--input-type=module', '-e']);
  assert.deepEqual(command.slice(-2), GENERATOR);
  assert.ok(logOf(ended).startsWith('$ node gen.mjs\n'));
  assert.equal(finishedRuns().at(-1).kind, kind);
});
