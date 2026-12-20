import '../sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { inspect } from 'node:util';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { awsCaller } from '../../../checks/remote/providers/aws/aws.mjs';
import { validConfig } from '../../../config/load.mjs';
import { run } from '../../../shell.mjs';
import { AWS_VARIABLES, fakeAws, remoteConfig, restoreRunner, runStep, twoCommits } from '../../checks/remote/support.mjs';
import { SCRIPT, SCRIPT_VARIABLES, watchScript } from '../../checks/remote/command/support.mjs';
import { fakeSsh } from '../../checks/remote/ssh/support.mjs';
import { fakeRunner as historyRunner } from '../../heavy/history/support.mjs';
import { fakeRunner as lessonsRunner } from '../../heavy/lessons/support.mjs';
import { recordCommands } from '../../parallel/qa/support.mjs';
import { fakeGitHub } from '../fake-github.mjs';
import { keptEnvironment } from './kept.mjs';

const PLANTED = 'planted-value-7f3a';
const TOKEN = 'planted-token-91bc';
const mask = { clean: (text) => text, cut: (text) => text };
let previous = null;
const undo = [];

afterEach(() => {
  restoreRunner();
  while (undo.length) undo.pop()();
  if (previous) useConfig(previous);
  previous = null;
});

function plant(name, value) {
  const before = process.env[name];
  process.env[name] = value;
  undo.push(() => (before === undefined ? delete process.env[name] : (process.env[name] = before)));
}

const everything = (calls) => `${JSON.stringify(calls)}${inspect(calls, { depth: null })}`;
const messageOf = (compare) => {
  try {
    compare();
  } catch (error) {
    return error.message;
  }
  return assert.fail('the comparison was expected to fail');
};

test('TC-fakes-keep-no-environment-01 a recorded call answers the variables the tests read by name', async () => {
  const aws = fakeAws();
  run('aws', ['s3', 'presign', 's3://b/k'], { env: { AWS_CLI_OUTPUT_ENCODING: 'UTF-8', AWS_CLI_FILE_ENCODING: 'UTF-8', AWS_PAGER: '' } });
  const [call] = aws.calls;
  assert.deepEqual([call.env.AWS_CLI_OUTPUT_ENCODING, call.env.AWS_CLI_FILE_ENCODING, call.env.AWS_PAGER], ['UTF-8', 'UTF-8', '']);

  restoreRunner();
  const script = watchScript();
  run('node', [SCRIPT], { env: { AUTOPILOT_RUN_ID: 'run-1' } });
  script.unwrap();
  assert.equal(script.calls[0].env.AUTOPILOT_RUN_ID, 'run-1');
});

test('TC-fakes-keep-no-environment-02 a failed comparison of the calls of the fake aws holds no value of the environment of the process', async () => {
  plant('PLANTED_SECRET_FOR_TEST', PLANTED);
  const aws = fakeAws();
  const call = awsCaller({ profile: 'p', region: 'r' }, '.', mask);

  await call(['s3', 'presign', 's3://b/k']);

  const message = messageOf(() => assert.deepEqual(aws.calls, []));
  assert.ok(message.includes('s3 presign'), message);
  assert.ok(!message.includes(PLANTED), 'the message holds the planted value');
  assert.equal(Object.hasOwn(aws.calls[0].env, 'PLANTED_SECRET_FOR_TEST'), false);
  assert.deepEqual(Object.keys(aws.calls[0].env).sort(), [...AWS_VARIABLES].sort());
});

test('TC-fakes-keep-no-environment-05 the comparison of the calls of a step that ran on the fake aws holds no value of the environment of the process', async () => {
  plant('PLANTED_SECRET_FOR_TEST', PLANTED);
  plant('AUTOPILOT_TOKEN', TOKEN);
  previous = useConfig(validConfig(remoteConfig()));
  const { root } = twoCommits();
  const aws = fakeAws();
  await runStep(['pytest -q'], { root });

  assert.ok(aws.calls.length > 0);
  const message = messageOf(() => assert.deepEqual(aws.calls, []));
  assert.ok(!message.includes(PLANTED) && !message.includes(TOKEN), 'the message holds a planted value');
});

const RECORDERS = [
  ['the fake aws', () => {
    const aws = fakeAws();
    run('aws', ['s3', 'presign', 's3://b/k'], { env: { AUTOPILOT_TOKEN: TOKEN, AWS_PAGER: '' } });
    return { calls: aws.calls, kept: ['AWS_PAGER', ''] };
  }],
  ['fakeSsh', () => {
    const ssh = fakeSsh();
    undo.push(() => rmSync(ssh.home, { recursive: true, force: true }));
    run('ssh', ['build-box', 'end'], { env: { AUTOPILOT_TOKEN: TOKEN } });
    return { calls: ssh.calls, kept: null };
  }],
  ['watchScript', () => {
    const script = watchScript();
    undo.push(script.unwrap);
    run('node', [SCRIPT], { env: { AUTOPILOT_TOKEN: TOKEN, AUTOPILOT_RUN_ID: 'run-1' } });
    return { calls: script.calls, kept: ['AUTOPILOT_RUN_ID', 'run-1'] };
  }],
  ['the ls-remote calls of the fake GitHub', () => {
    const github = fakeGitHub({ lsRemote: { stdout: '' } });
    run('git', ['ls-remote', 'origin'], { env: { AUTOPILOT_TOKEN: TOKEN, GIT_TERMINAL_PROMPT: '0' } });
    return { calls: github.lsRemoteCalls, kept: ['GIT_TERMINAL_PROMPT', '0'] };
  }],
  ['recordCommands', () => {
    const calls = recordCommands();
    run('flutter', ['pub', 'get'], { env: { AUTOPILOT_TOKEN: TOKEN } });
    return { calls, kept: null };
  }],
  ['the fakeRunner of heavy/history', () => {
    const { runner, calls } = historyRunner({});
    runner('node', ['--test'], { env: { AUTOPILOT_TOKEN: TOKEN }, timeoutMs: 1 });
    return { calls, kept: null };
  }],
  ['the fakeRunner of heavy/lessons', () => {
    const { runner, calls } = lessonsRunner({});
    runner('node', ['--test'], { env: { AUTOPILOT_TOKEN: TOKEN }, timeoutMs: 1 });
    return { calls, kept: null };
  }],
];

for (const [name, record] of RECORDERS) {
  test(`TC-fakes-keep-no-environment-03 ${name} keeps no variable it is not asked for`, () => {
    const { calls, kept } = record();

    assert.equal(calls.length, 1);
    assert.ok(!everything(calls).includes(TOKEN), 'a kept call holds the planted token');
    if (kept) assert.equal(calls[0].env[kept[0]], kept[1]);
  });
}

test('TC-fakes-keep-no-environment-04 a call with no environment keeps an empty one', () => {
  const aws = fakeAws();
  run('aws', ['s3', 'presign', 's3://b/k']);

  assert.deepEqual(aws.calls[0].env, {});
  assert.equal(aws.calls[0].env.AWS_PAGER, undefined);
  assert.deepEqual(keptEnvironment(undefined, SCRIPT_VARIABLES), {});
});

test('TC-fakes-keep-no-environment-04 a variable of the call that is empty or not asked for', () => {
  assert.deepEqual(keptEnvironment({ AWS_PAGER: '', OTHER: 'x' }, ['AWS_PAGER', 'ABSENT']), { AWS_PAGER: '' });
});
