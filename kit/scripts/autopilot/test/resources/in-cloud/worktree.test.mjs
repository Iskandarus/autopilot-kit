import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fakeAws, git, restoreRunner, untar } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { readState } from '../support.mjs';
import { environmentOf, finishedRuns, gitState, runCloud, tempLeft, world } from './support.mjs';

afterEach(() => restoreRunner());

test('TC-run-in-the-cloud-01 a free command runs in the cloud on the worktree as it stands, with no ignored or secret file, and leaves git as it was', async () => {
  const { root, api } = world();
  const before = gitState(root);
  const clock = fakeClock();
  const fake = fakeAws({ clock });

  const { code, stdout, stderr, last, startedHere } = await runCloud(['--cwd', api, '--', 'pytest', '-q', 'new_test.py'], { clock });

  const index = readFileSync(join(root, '.git', 'index')).toString('base64');
  assert.equal(code, 0, stderr.join('\n'));
  const files = untar([...fake.uploads.values()].at(-1));
  assert.equal(files.get('api/app.py'), 'uncommitted');
  assert.ok(files.has('api/new_test.py'));
  assert.deepEqual([files.has('build/out.bin'), files.has('.env')], [false, false]);
  const [override] = fake.of('ecs run-task')[0].parameters[1].containerOverrides;
  assert.deepEqual(override.command, ['pytest', '-q', 'new_test.py']);
  const environment = environmentOf(override);
  assert.deepEqual([environment.AUTOPILOT_CHECK_FOLDER, environment.AUTOPILOT_LIMIT_SECONDS], ['api', '1800']);
  assert.ok(stdout.includes('12 passed in 3.41s\n'), stdout);
  assert.match(last, /^resources run: passed in the cloud \(\d+ s on FARGATE_SPOT, log .+cloud-run-[0-9a-f]{8}\.log\)$/);
  assert.equal(index, before.index);
  assert.deepEqual(gitState(root), before);
  const finished = finishedRuns().at(-1);
  assert.deepEqual([finished.kind, finished.result, finished.capacity, finished.commit, 'command' in finished], ['run: pytest -q api/**', 'passed', 'FARGATE_SPOT', before.head, false]);
  assert.deepEqual(startedHere, []);
  assert.deepEqual(readState(process.env.AUTOPILOT_RESOURCES_DIR), []);
  assert.deepEqual(tempLeft(), []);
});

test('TC-run-in-the-cloud-01 a file staged in the index and edited again goes as the worktree holds it, and the index keeps what was staged', async () => {
  const { root, api } = world();
  git(root, 'add', 'api/app.py');
  writeFiles(root, { 'api/app.py': 'edited after staging' });
  const before = gitState(root);
  const clock = fakeClock();
  const fake = fakeAws({ clock });

  const { code } = await runCloud(['--cwd', api, '--', 'pytest', '-q'], { clock });

  assert.equal(code, 0);
  assert.equal(untar([...fake.uploads.values()].at(-1)).get('api/app.py'), 'edited after staging');
  assert.equal(git(root, 'show', ':api/app.py'), 'uncommitted');
  assert.deepEqual(gitState(root), before);
});

test('TC-run-in-the-cloud-01 the log of the run holds the command, the log of the container and its end', async () => {
  const { api } = world();
  const clock = fakeClock();
  fakeAws({ clock });

  const { last } = await runCloud(['--cwd', api, '--', 'pytest', '-q'], { clock });

  const log = readFileSync(last.match(/, log (.+)\)$/)[1], 'utf8');
  assert.ok(log.startsWith('$ pytest -q\n'), log);
  assert.ok(log.includes('collected 12 items\n12 passed in 3.41s\n'), log);
  assert.ok(log.trimEnd().endsWith('=> run: pytest -q passed'), log);
});
