import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parentPlace } from '../../../heavy/run/places.mjs';
import { WRAPPED_REFUSAL } from '../../../owner/heavy.mjs';
import { PLACE_VARIABLE } from '../../../resources/run.mjs';
import { queueFolder, readHistory, readState, request, setup } from '../../resources/support.mjs';

const RESOURCES = fileURLToPath(new URL('../../../resources/resources.mjs', import.meta.url));
const HERE = fileURLToPath(new URL('./', import.meta.url));
const throughShell = process.platform === 'win32'
  ? (command) => ['cmd.exe', '/d', '/c', ...command]
  : (command) => ['sh', '-c', '"$@"; exit $?', 'sh', ...command];
const SHELLS_BETWEEN = [['the direct child', 0], ['a process behind one shell', 1], ['a process behind two shells', 2]];

/** Runs `ask-parent.mjs <step>` under a real `resources run cpu` on a fresh state folder with `shells` shells between; answers what it printed and the history of the queue. */
function askUnderRun(step, shells) {
  const dir = queueFolder();
  let command = ['node', 'ask-parent.mjs', step];
  for (let index = 0; index < shells; index += 1) command = throughShell(command);
  const { status, stdout, stderr } = spawnSync(process.execPath, [RESOURCES, 'run', 'cpu', '--holder', 'wrapper', '--cwd', HERE, '--', ...command], {
    env: { ...process.env, AUTOPILOT_RESOURCES_DIR: dir },
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(status, 0, stderr);
  assert.deepEqual(readState(dir), []);
  const lines = readHistory(dir);
  assert.deepEqual(lines.map(({ event, outcome }) => [event, outcome]), [['joined', undefined], ['admitted', undefined], ['ended', 'done']]);
  const { parent, ...answer } = JSON.parse(stdout);
  assert.equal(parent === lines[0].pid, shells === 0, 'the wrapper is the parent only with no shell between');
  return answer;
}

for (const [who, shells] of SHELLS_BETWEEN) {
  test(`TC-checks-remote-07 ${who} of run cpu finds its place as checks does, joins nothing and ends on its own`, () => {
    assert.deepEqual(askUnderRun('checks', shells), { asked: 0, refusal: null, passed: [true] });
  });
}

test('TC-checks-remote-07 ready behind a shell of run cpu gives its refusal for a wrapped call instead of waiting', () => {
  assert.deepEqual(askUnderRun('ready', 1), { asked: 0, refusal: WRAPPED_REFUSAL, passed: [] });
});

test('TC-checks-remote-07 the key of a place finds a parent only while that place holds cpu in the queue asked', () => {
  const { queue } = setup();
  const [first, second] = ['first', 'second'].map((holder) => queue.enqueue(request(holder)).key);
  const device = queue.enqueue(request('device', { resource: 'emulator-5554' })).key;
  const found = (key, asked = queue) => parentPlace(asked, { [PLACE_VARIABLE]: key }) !== null;

  assert.deepEqual([found(first), found(second), found(device), found(''), found(undefined)], [true, false, false, false, false]);
  assert.equal(found(first, setup().queue), false);

  queue.release(first, 'done');

  assert.deepEqual([found(first), found(second)], [false, true]);
});
