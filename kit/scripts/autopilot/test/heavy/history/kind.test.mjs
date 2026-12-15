import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kindOf } from '../../../heavy/history/kind.mjs';
import { cli } from '../run/cli.mjs';
import { runLines } from '../../resources/history/lines.mjs';
import { until } from '../run/support.mjs';

const ROOT = 'D:/repo';
const kind = (line, folder = '', given) => {
  const [program, ...args] = line;
  return kindOf({ program, args, cwd: folder ? `${ROOT}/${folder}` : ROOT, root: ROOT, given });
};

test('TC-one-queue-one-history-06 four spellings of one test file run agree on run: node --test kit/a/*', () => {
  assert.deepEqual([
    kind(['node', '--test', 'kit/a/x.test.mjs']),
    kind(['node', '--test', '--test-reporter=spec', '.\\kit\\a\\y.test.mjs']),
    kind(['C:\\Program Files\\nodejs\\node.exe', '--test', 'kit/a/*.test.mjs']),
    kind(['node', '--test', 'a/x.test.mjs'], 'kit'),
  ], Array(4).fill('run: node --test kit/a/*'));
});

test('TC-one-queue-one-history-06 a glob through ** covers the folder before it', () => {
  assert.equal(kind(['node', '--test', 'kit/scripts/**/*.test.mjs']), 'run: node --test kit/scripts/**');
});

test('TC-one-queue-one-history-06 a batch file in a subfolder keeps its words and its folder and drops an option with its value', () => {
  assert.equal(kind(['flutter.bat', 'test', '--concurrency', '4', 'test/post/'], 'app'), 'run: flutter test app/test/post/**');
  assert.equal(kind(['flutter', 'analyze'], 'app'), 'run: flutter analyze app/**');
});

test('TC-one-queue-one-history-06 the option after the program stays and the value of a later one is left out', () => {
  assert.equal(kind(['python', '-m', 'pytest', '--token', 'abc', 'tests/unit/']), 'run: python -m pytest tests/unit/**');
});

test('TC-one-queue-one-history-06 a script right after its interpreter keeps its own name', () => {
  assert.equal(kind(['node', '.scratch/mutate.mjs', '3']), 'run: node .scratch/mutate.mjs');
});

test('TC-one-queue-one-history-06 a shell with a command text has no kind unless --kind names one', () => {
  assert.equal(kind(['bash', '-c', 'cd app && flutter test']), null);
  assert.equal(kind(['bash', '-c', 'cd app && flutter test'], '', 'looks suite'), 'run: looks suite');
  assert.equal(kind(['cmd.exe', '/d', '/s', '/c', 'flutter test']), null);
  assert.equal(kind(['powershell', '-Command', 'flutter test']), null);
});

test('TC-one-queue-one-history-06 no value of an option gets into a run line of resources run', async () => {
  const run = cli(['run', 'cpu', '--holder', 'kinds', '--', 'python', '-m', 'pytest', '--token', 'abc', 'tests/unit/']);
  const running = run.run();
  await until(() => run.child.listenerCount('exit') > 0, 'the start of the command');
  run.child.emit('exit', 0);
  assert.equal(await running, 0);
  const lines = runLines(run.dir);
  assert.deepEqual(lines.map(({ event, kind: named }) => [event, named]), [['started', 'run: python -m pytest tests/unit/**'], ['finished', 'run: python -m pytest tests/unit/**']]);
  assert.equal(JSON.stringify(lines).includes('abc'), false);
  assert.equal('command' in lines[1], false);
});

test('TC-one-queue-one-history-06 --kind names the kind of a shell command in its run lines', async () => {
  const run = cli(['run', 'cpu', '--holder', 'kinds', '--kind', 'looks suite', '--', 'bash', '-c', 'cd app && flutter test']);
  const running = run.run();
  await until(() => run.child.listenerCount('exit') > 0, 'the start of the command');
  run.child.emit('exit', 0);
  assert.equal(await running, 0);
  assert.deepEqual(runLines(run.dir).map(({ kind: named }) => named), ['run: looks suite', 'run: looks suite']);
});
