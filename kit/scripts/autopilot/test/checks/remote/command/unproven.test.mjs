import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { VCPU_LIMIT } from '../../../steps/cloud-choice/support.mjs';
import { HOLDER } from '../../../steps/ready/support.mjs';
import { PYTEST } from '../../../steps/remote-gates/support.mjs';
import { modeWorld } from '../../../steps/run-on/support.mjs';
import { runLines } from '../../../resources/history/lines.mjs';
import { runCloud, world as cloudWorld } from '../../../resources/in-cloud/support.mjs';
import { fakeAws, restoreRunner } from '../support.mjs';
import { COMMAND, ended, probed, proofOf, restoreWorld, watchScript } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const NOT_DOWNLOADED = 'autopilot-entrypoint: the archive could not be downloaded (HTTP 403)';
const OTHER_MARK = 'e'.repeat(32);
const withOtherMark = (text) => text.replace(/[0-9a-f]{32}/, OTHER_MARK);

const UNPROVEN = [
  { name: 'ends with 0 and prints nothing', run: () => ended(0), reason: 'the script ended with 0 before the check started' },
  { name: 'ends with 1 and says why', run: () => ended(1, '', 'quota exceeded\n'), reason: 'the script ended with 1 before the check started: quota exceeded' },
  { name: 'prints a start and no end and ends with 1', run: (call) => ended(1, proofOf(call).start), reason: "the script ended with 1 before the check's end was seen" },
  { name: 'prints a start and no end and ends with 0', run: (call) => ended(0, `${proofOf(call).start}12 passed\n`), reason: "the script ended with 0 before the check's end was seen" },
  {
    name: 'prints lines with another mark',
    run: (call) => ended(0, withOtherMark(proofOf(call).start) + withOtherMark(proofOf(call).end(0))),
    reason: `the script ended with 0 before the check started: autopilot-proof-${OTHER_MARK}:end:0:180000`,
  },
  { name: 'ends with the line of the entrypoint', run: () => ended(120, 'starting\n', `${NOT_DOWNLOADED}\n`), reason: NOT_DOWNLOADED },
  { name: 'could not be started', run: () => ended(null, '', 'spawn nope ENOENT\n'), reason: 'the script could not be started: spawn nope ENOENT' },
  { name: 'is ended by a signal of another', run: () => ended(null, 'renting\n'), reason: 'the script was ended by a signal before the check started: renting' },
  { name: 'prints an end cut short', run: (call) => ended(0, proofOf(call).start + proofOf(call).end(0).split(':180000')[0]), reason: "the script ended with 0 before the check's end was seen" },
  { name: 'prints two ends with different codes', run: (call) => ended(0, proofOf(call).end(1) + proofOf(call).end(0)), reason: 'the script printed two ends of the check, with 1 and with 0' },
];

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
  restoreWorld();
  restoreRunner();
});

for (const { name, run, reason } of UNPROVEN) {
  test(`TC-own-cloud-script-02 a script that ${name} gives no verdict`, async () => {
    const { code, json, calls } = await probed({ answers: { run } });

    assert.deepEqual([code, json.ok, json.result, json.exitCode, json.reason], [1, false, 'refused', null, reason]);
    assert.deepEqual(calls.map(({ action }) => action), ['run', 'end']);
  });

  test(`TC-own-cloud-script-02 in hybrid the check runs here when the script ${name}`, async (t) => {
    world = await modeWorld({ runOn: 'hybrid', change: (raw) => { raw.remote = { ...COMMAND }; } });
    const { calls, unwrap } = watchScript({ run });
    t.after(unwrap);

    const result = await world.checks();

    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(result.remote, { ran: [], fellBack: [{ check: PYTEST, reason }] });
    assert.ok(world.localRuns().includes(PYTEST));
    assert.deepEqual([calls.map(({ action }) => action), world.fake.calls], [['run', 'end'], []]);
  });
}

test('a script that says its cloud had no room leaves no noRoom, and the next gate in hybrid calls it again', async (t) => {
  world = await modeWorld({ runOn: 'hybrid', change: (raw) => { raw.remote = { ...COMMAND }; } });
  const { calls, unwrap } = watchScript({ run: () => ended(1, '', `${VCPU_LIMIT}\n`) });
  t.after(unwrap);

  for (const gate of [1, 2]) {
    const { ok, reason } = await world.checks();

    assert.equal(ok, true, reason);
    assert.equal(calls.filter(({ action }) => action === 'run').length, gate);
  }
  const inCloud = runLines(world.queued.dir).filter(({ event, machine }) => event === 'finished' && machine === 'command/example-sandbox');
  assert.deepEqual(inCloud.map((line) => [line.result, 'noRoom' in line]), [['noVerdict', false], ['noVerdict', false]]);
});

const NO_TEMP = 'autopilot-entrypoint: the temp folder of the check could not be made (ENOSPC)';
const REMOVING = 'removing the machine\n';
const OWN_LINES = [
  { name: 'on stdout, with words of the script on stderr', output: ({ start, end }) => [`${start}${NO_TEMP}\n${end(125)}`, REMOVING] },
  { name: 'on stdout, with words of the script behind the end', output: ({ start, end }) => [`${start}${NO_TEMP}\n${end(125)}${REMOVING}`, ''] },
  { name: 'behind the end on stdout, with nothing on stderr', output: ({ start, end }) => [`${start}${end(125)}${NO_TEMP}\n`, ''] },
  { name: 'behind the end on stdout, between other words', output: ({ start, end }) => [`${start}${end(125)}ExperimentalWarning\n${NO_TEMP}\n${REMOVING}`, ''] },
  { name: 'on stderr, with words of the script after it', output: ({ start, end }) => [`${start}${end(125)}`, `${NO_TEMP}\n${REMOVING}`] },
];

for (const { name, output } of OWN_LINES) {
  test(`TC-own-cloud-script-02 an end with a code of the entrypoint and its line ${name} gives no verdict`, async () => {
    const { json } = await probed({ answers: { run: (call) => ended(0, ...output(proofOf(call))) } });

    assert.deepEqual([json.result, json.exitCode, json.reason], ['refused', null, NO_TEMP]);
  });
}

test('TC-own-cloud-script-02 an end with 0 is a pass with a line of the entrypoint behind it too', async () => {
  const { json } = await probed({ answers: { run: (call) => ended(0, `${proofOf(call).start}${proofOf(call).end(0)}${NO_TEMP}\n`) } });

  assert.deepEqual([json.result, json.exitCode], ['pass', 0]);
});

test('TC-own-cloud-script-02 a program the machine lacks gives run cloud no verdict whatever the script says after it', async (t) => {
  fakeAws();
  const { api } = cloudWorld({ remote: COMMAND });
  const missing = 'autopilot-entrypoint: the command "nope" could not be started (ENOENT)\n';
  const { unwrap } = watchScript({ run: (call) => ended(0, `${proofOf(call).start}${missing}${proofOf(call).end(127)}`, REMOVING) });
  t.after(unwrap);

  const ran = await runCloud(['--cwd', api, '--', 'nope']);

  assert.ok(ran.last.startsWith('resources run: no verdict of the cloud: the image could not start "nope"'), ran.last);
});

test('a code of the entrypoint with its line only in the middle of the output is the code of the command', async () => {
  for (const [behind, stderr] of [['', REMOVING], [REMOVING, '']]) {
    const { json, log } = await probed({ answers: { run: (call) => ended(0, `${proofOf(call).start}${NO_TEMP}\n1 failed\n${proofOf(call).end(125)}${behind}`, stderr) } });

    assert.deepEqual([json.result, json.exitCode], ['fail', 125]);
    assert.match(log, /the code 125 is taken as the command's/);
  }
});

test('TC-own-cloud-script-02 a command too long for this computer is refused before anything starts', async () => {
  const { json, calls, left } = await probed({ run: ['node', '-e', `//${'x'.repeat(140000)}`], answers: {} });

  assert.equal(json.result, 'refused');
  assert.match(json.reason, /^the command of the check takes \d+ characters with its steps, more than the \d+ this computer can start the script with$/);
  assert.deepEqual([calls, json.taskLeft, left], [[], undefined, []]);
});

test('the marked lines are found behind a word a log puts before them, with CRLF, behind a line with no end and on either stream', async () => {
  for (const output of [
    ({ start, end }) => [`check | ${start}check | ok\ncheck | ${end(3)}`, ''],
    ({ start, end }) => [`${start}ok\n${end(3)}`.replace(/\n/g, '\r\n'), ''],
    ({ start, end }) => [`${start}ok${end(3)}`, ''],
    ({ start, end }) => ['renting\n', `${start}ok\n${end(3)}removing\n`],
  ]) {
    const { json, log } = await probed({ answers: { run: (call) => ended(0, ...output(proofOf(call))) } });

    assert.deepEqual([json.result, json.exitCode], ['fail', 3], log);
    assert.match(log, /ok\r?\n/);
    assert.ok(!log.includes('autopilot-proof-'), log);
  }
});

test('a secret of the environment and one that holds it are hidden in the log and in the reason', async (t) => {
  const secrets = { EXAMPLE_CLOUD_KEY: 'short-secret', EXAMPLE_CLOUD_TOKEN: 'short-secret-and-its-rest\n' };
  Object.assign(process.env, secrets);
  t.after(() => Object.keys(secrets).forEach((name) => delete process.env[name]));

  const { json, log } = await probed({ answers: { run: () => ended(1, 'using short-secret\n', 'no access with short-secret-and-its-rest\n') } });

  assert.equal(json.reason, 'the script ended with 1 before the check started: no access with <hidden>');
  assert.match(log, /using <hidden>\nno access with <hidden>\n/);
});

test('a secret among the words of the check is hidden in the first line of the log', async (t) => {
  process.env.EXAMPLE_CLOUD_KEY = 'short-secret';
  t.after(() => delete process.env.EXAMPLE_CLOUD_KEY);

  const { log } = await probed({ run: ['pytest', '--key=short-secret'], answers: { run: () => ended(1) } });

  assert.ok(log.startsWith('$ pytest --key=<hidden>\n'), log);
});

test('a variable the project names in secretVariables is hidden whatever its name and length', async (t) => {
  process.env.EXAMPLE_DATABASE = 'pg://x7';
  t.after(() => delete process.env.EXAMPLE_DATABASE);

  const { json } = await probed({ change: (raw) => { raw.secretVariables = ['EXAMPLE_DATABASE']; }, answers: { run: () => ended(1, '', 'no answer of pg://x7\n') } });

  assert.equal(json.reason, 'the script ended with 1 before the check started: no answer of <hidden>');
});

test('TC-own-cloud-script-01 the last line of the log names a configured check as it is, where ready looks for it, also when a secret has that name', async (t) => {
  process.env.EXAMPLE_DATABASE = 'probe';
  t.after(() => delete process.env.EXAMPLE_DATABASE);

  const { log } = await probed({ change: (raw) => { raw.secretVariables = ['EXAMPLE_DATABASE']; }, answers: { run: (call) => ended(0, `${proofOf(call).start}probe ok\n${proofOf(call).end(0)}`) } });

  assert.ok(log.endsWith('\n<hidden> ok\n=> probe passed\n\n'), log);
});
