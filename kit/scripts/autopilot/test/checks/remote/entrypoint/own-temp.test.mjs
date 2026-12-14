import { mainFolder } from '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { runRemote } from '../../../../checks/remote/remote.mjs';
import { config, useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { checkIn } from '../../../../gates.mjs';
import { runHeavyChecks } from '../../../../heavy/run/remote.mjs';
import { placeFields } from '../../../../heavy/run/places.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { entrypoint, environment, serveCommit } from '../image/support.mjs';
import { fakeAws, logPage, remoteConfig, restoreRunner, runStep, stoppedTask, twoCommits } from '../support.mjs';

const ADDED_CHARACTERS = 2000;
const MISSING = join(mainFolder().root, 'missing');

let previous = null;

afterEach(() => {
  restoreRunner();
  if (previous) useConfig(previous);
  previous = null;
});

const node = (script, ...args) => ['node', '-e', script, '--', ...args];

/** The project whose check `probe` runs `run`, at a commit. */
function project(run, fields = { ownTemp: true }) {
  const raw = remoteConfig();
  raw.checks.always = [{ name: 'probe', run, ...fields }];
  const replaced = useConfig(validConfig(raw));
  previous ??= replaced;
  const { root, a } = twoCommits();
  return { root, commit: a };
}

async function byName({ root, commit }) {
  const { json } = await runStep(['probe', commit], { root });
  return { result: json.result, exitCode: json.exitCode, reason: json.reason, log: readFileSync(json.log, 'utf8') };
}

async function throughGates({ root, commit }) {
  const log = join(root, '..', 'gate.log');
  writeFileSync(log, '');
  const clock = { ...fakeClock(), signals: new EventEmitter() };
  const [check] = config().checks.always.map(checkIn(root));
  const local = () => assert.fail('a check ran on this machine');
  const cloud = () => placeFields({ step: 'checks', what: 'probe', minutes: 1 });
  const { failures, runs, remote } = await runHeavyChecks([check], { choice: { commit, fallsBack: false }, root, log, local, cloud, clock });
  const result = remote.noVerdict ? 'refused' : failures.length > 0 ? 'fail' : 'pass';
  return { result, exitCode: runs[0]?.row.exitCode ?? null, reason: remote.noVerdict?.reason, log: readFileSync(log, 'utf8') };
}

const WAYS = { 'by name': byName, 'through the gates': throughGates };

const commandOf = (fake) => fake.of('ecs run-task')[0].parameters[1].containerOverrides[0].command;

/** The command the step sends for the check, the run being ended as a pass. */
async function sentBy(way, where) {
  const fake = fakeAws({ script: { 'ecs describe-tasks': [stoppedTask()] } });
  await way(where);
  return commandOf(fake);
}

const linesOf = ({ stdout, stderr }) => `${stdout}\n${stderr}`.split('\n').filter(Boolean);

/** What the step answers when its container ended as `ended`. */
function answerTo(way, where, ended) {
  fakeAws({ script: { 'ecs describe-tasks': [stoppedTask({ exitCode: ended.code })], 'logs get-log-events': [logPage(linesOf(ended), 'f/1')] } });
  return way(where);
}

const LEAKING = `
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
mkdirSync(join(require('node:os').tmpdir(), 'leak-abc'));
process.stderr.write('no end of line');
process.exitCode = Number(process.argv[1]);
`;

for (const [name, way] of Object.entries(WAYS)) {
  for (const [ended, exitCode] of [[0, 1], [7, 7]]) {
    test(`TC-own-temp-in-cloud-01 a check ${name} that ends with ${ended} and leaves a folder fails with ${exitCode} and names it`, async (t) => {
      const where = project(node(LEAKING, String(ended)));
      const container = await entrypoint(await sentBy(way, where), environment(await serveCommit(t)));

      const line = `autopilot: the command ended with ${ended}, and left in its temp folder: leak-abc`;
      assert.equal(container.code, exitCode);
      assert.equal(linesOf(container).at(-1), line);

      const answer = await answerTo(way, where, container);
      assert.deepEqual([answer.result, answer.exitCode], ['fail', exitCode]);
      assert.ok(answer.log.startsWith(`$ node -e ${LEAKING} -- ${ended}\n`), answer.log);
      assert.ok(answer.log.endsWith(`\n${line}\n=> probe failed with ${exitCode}\n\n`), answer.log);
    });
  }
}

const LOOKING = `
const { readdirSync, writeFileSync } = require('node:fs');
const { TEMP, TMP, TMPDIR } = process.env;
const [seen, code, ...args] = process.argv.slice(1);
writeFileSync(seen, JSON.stringify({ temps: [TEMP, TMP, TMPDIR], held: readdirSync(TEMP), args }));
process.stdout.write('one\\n');
process.stderr.write('two\\n');
process.exitCode = Number(code);
`;
const ARGUMENTS = ['a b', '"q"', '*', ''];

async function sentFor(run, fields) {
  const { root, commit } = project(['true']);
  const fake = fakeAws({ script: { 'ecs describe-tasks': [stoppedTask()] } });
  const clock = fakeClock();
  await runRemote({ check: { name: 'probe', run, folder: '', limitMs: 60000, ...fields }, commit }, { root, now: clock.now, sleep: clock.sleep, signals: new EventEmitter() });
  return commandOf(fake);
}

for (const code of [0, 7]) {
  test(`TC-own-temp-in-cloud-02 a command that ends with ${code} and leaves nothing keeps its arguments, its output and its code`, async (t) => {
    const seen = join(mainFolder().root, 'seen.json');
    const run = node(LOOKING, seen, String(code), ...ARGUMENTS);
    const env = environment(await serveCommit(t));
    const command = await sentFor(run, { ownTemp: true });

    assert.deepEqual(await entrypoint(command, env), { code, stdout: 'one\n', stderr: 'two\n' });
    const { temps, held, args } = JSON.parse(readFileSync(seen, 'utf8'));
    assert.equal(new Set(temps).size, 1);
    assert.notEqual(temps[0], env.TEMP);
    assert.deepEqual(held, []);
    assert.deepEqual(args, ARGUMENTS);
  });
}

test('a command a signal ends gives the code it gives without ownTemp', async (t) => {
  const run = node("process.kill(process.pid, 'SIGKILL')");
  const env = environment(await serveCommit(t));
  const plain = await entrypoint(run, env);

  assert.notEqual(plain.code, 0);
  assert.deepEqual(await entrypoint(await sentFor(run, { ownTemp: true }), env), plain);
});

test('TC-own-temp-in-cloud-02 the step adds under 2000 characters, and nothing without ownTemp', async () => {
  const run = node(LOOKING, 'seen.json', '0', ...ARGUMENTS);
  const command = await sentFor(run, { ownTemp: true });

  assert.deepEqual(command.slice(-run.length), run);
  assert.ok(JSON.stringify(command).length - JSON.stringify(run).length < ADDED_CHARACTERS);
  assert.deepEqual(await sentFor(run, {}), run);
});

for (const [name, way] of Object.entries(WAYS)) {
  test(`TC-own-temp-in-cloud-02 a configured check ${name} without ownTemp is sent as configured`, async () => {
    const run = node('0', 'a b', '"q"', '*');
    assert.deepEqual(await sentBy(way, project(run, {})), run);
  });
}

const REMOVING = "require('node:fs').rmSync(require('node:os').tmpdir(), { recursive: true })";
const NO_FOLDER = { TEMP: MISSING, TMP: MISSING, TMPDIR: MISSING };

const inContainer = async (t, command) => entrypoint(command, environment(await serveCommit(t)));

function withNoTemp(t, [file, ...args]) {
  const { status: code, stdout, stderr } = spawnSync(file, args, { env: { ...process.env, ...NO_FOLDER }, encoding: 'utf8', windowsHide: true });
  return { code, stdout, stderr };
}

const FAULTS = [
  { name: 'whose command removes its temp folder', run: node(REMOVING), end: inContainer, code: 1, line: 'autopilot: the command ended with 0, and its temp folder could not be read (ENOENT)', result: 'fail' },
  { name: 'whose temp folder cannot be made', run: node('0'), end: withNoTemp, code: 125, line: 'autopilot-entrypoint: the temp folder of the check could not be made (ENOENT)', result: 'refused' },
  { name: 'whose command the image does not hold', run: ['no-such-binary-xyz'], end: inContainer, code: 127, line: 'autopilot-entrypoint: the command "no-such-binary-xyz" could not be started (ENOENT)', result: 'fail' },
];

for (const [way, run] of Object.entries(WAYS)) {
  for (const fault of FAULTS) {
    test(`TC-own-temp-in-cloud-03 a check ${way} ${fault.name} ends with ${fault.code} and answers ${fault.result}`, async (t) => {
      const where = project(fault.run);
      const container = await fault.end(t, await sentBy(run, where));

      assert.equal(existsSync(MISSING), false);
      assert.equal(container.code, fault.code);
      assert.deepEqual(linesOf(container), [fault.line]);

      const answer = await answerTo(run, where, container);
      const refused = fault.result === 'refused';
      assert.deepEqual([answer.result, answer.exitCode, answer.reason], [fault.result, refused ? null : fault.code, refused ? fault.line : undefined]);
      assert.ok(answer.log.includes(`${fault.line}\n`), answer.log);
    });
  }
}
