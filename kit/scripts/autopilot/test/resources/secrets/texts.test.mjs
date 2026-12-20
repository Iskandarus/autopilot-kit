import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { main } from '../../../resources/resources.mjs';
import { fakeSsh } from '../../checks/remote/ssh/support.mjs';
import { failed, fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { runLines } from '../history/lines.mjs';
import { runCloud, world } from '../in-cloud/support.mjs';
import { entriesOf } from '../kinds/support.mjs';
import { MINUTE, children, finishedIn, fresh, limitWorld, runHere } from '../local-limit/support.mjs';
import { readState } from '../support.mjs';
import { NAMED, PROVIDERS, PYTEST, PYTEST_KEPT, SECRET, leaksIn, plant, printedBy, whatByEvent } from './support.mjs';

beforeEach(plant);
afterEach(() => restoreRunner());

/** Runs `argv` here for 1 min to the exit `code` in the folder `api` of the project on a queue of its own, or on the one of `at`. */
async function ranHere(argv, { code = 0, at = { api: limitWorld({ project: NAMED }).api, ...fresh() } } = {}) {
  const { api, clock, dir } = at;
  const ran = await runHere(argv, { cwd: api, clock, dir, kids: children(clock, [{ pid: 777, exitAt: MINUTE, code }]) });
  return { ...ran, at };
}

test('TC-secrets-in-the-queue-06 a kind that holds the value is written, counted and printed with it hidden', async () => {
  const kind = 'run: tool login <hidden> api/**';

  const first = await ranHere(['--', 'tool', 'login', SECRET]);
  const second = await ranHere(['--', 'tool', 'login', SECRET], { at: first.at });

  const { api, clock, dir } = first.at;
  assert.deepEqual([first.code, first.err], [0, []]);
  assert.deepEqual([second.code, second.err], [0, [`resources run: the last run of "${kind}" here took 1 min`]]);
  assert.deepEqual(runLines(dir).map((line) => [line.event, line.kind]), [['started', kind], ['finished', kind], ['started', kind], ['finished', kind]]);
  assert.ok((await printedBy(['history'], { dir, clock })).includes(`  ${kind}  passed`));
  assert.deepEqual((await entriesOf({ cwd: api, clock, dir })).map((entry) => [entry.kind, entry.here.runs]), [[kind, 2]]);
  assert.deepEqual(leaksIn(dir), []);
});

test('TC-secrets-in-the-queue-06 the reason of --why is written and printed with the value hidden', async () => {
  const { code, err, at } = await ranHere(['--why', `needs ${SECRET}`, '--', 'pytest', '-q']);

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(finishedIn(at.dir).map(({ why }) => why), ['needs <hidden>']);
  assert.deepEqual((await entriesOf({ cwd: at.api, ...at })).map(({ hereOnly }) => hereOnly.why), ['needs <hidden>']);
  assert.deepEqual(leaksIn(at.dir), []);
});

test('TC-secrets-in-the-queue-06 join hides the value in its --what', async () => {
  const { api } = limitWorld({ project: NAMED });
  const { clock, dir } = fresh();
  let stdout = '';

  const code = await main(['join', 'cpu', '--holder', 'session-a', '--what', `db ${SECRET}`], { dir, cwd: api, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null, out: (text) => { stdout += text; } });

  assert.equal(code, 0);
  assert.equal(JSON.parse(stdout).what, 'db <hidden>');
  assert.deepEqual(readState(dir).map(({ what }) => what), ['db <hidden>']);
  assert.deepEqual(whatByEvent(dir), [['joined', 'db <hidden>'], ['admitted', 'db <hidden>']]);
});

test('TC-secrets-in-the-queue-06 the lesson of a failed run names its command with the value hidden', async () => {
  const { code } = await ranHere(['--', ...PYTEST], { code: 127 });

  assert.equal(code, 127);
  const heavy = process.env.AUTOPILOT_HEAVY_DIR;
  const lessons = JSON.parse(readFileSync(join(heavy, 'lessons.json'), 'utf8'));
  assert.deepEqual(lessons.map(({ kind, check }) => [kind, check]), [['missing-tool', `run: ${PYTEST_KEPT}`]]);
  assert.ok(readFileSync(join(heavy, 'lessons.md'), 'utf8').includes(`missing-tool on run: ${PYTEST_KEPT} `));
  assert.deepEqual(leaksIn(heavy), []);
});

const logOf = ({ last }) => readFileSync(last.match(/, log (.*)\)$/)[1], 'utf8');

for (const { name, remote, put } of PROVIDERS.filter((provider) => provider.name !== 'command')) {
  test(`TC-secrets-in-the-queue-06 the log of a run in the cloud on ${name} hides the value`, async () => {
    const { api } = world({ remote, project: NAMED });
    const { clock, dir } = fresh();
    put(clock, () => {});

    const ran = await runCloud(['--cwd', api, '--', ...PYTEST], { clock, dir });

    assert.equal(ran.code, 0, ran.stderr.join('\n'));
    const log = logOf(ran);
    assert.ok(log.startsWith(`$ ${PYTEST_KEPT}\n`), log);
    assert.ok(log.endsWith(`\n=> run: ${PYTEST_KEPT} passed\n\n`), log);
    assert.ok(!log.includes(SECRET) && !ran.stdout.includes(SECRET), log);
  });
}

const REFUSED = [
  { name: 'aws', put: (clock) => fakeAws({ clock, script: { 'ecs run-task': [failed(254, `no user for ${SECRET}`)] } }) },
  { name: 'ssh', put: (clock) => fakeSsh({ clock, script: { start: () => failed(1, `no user for ${SECRET}`) } }) },
];

for (const { name, put } of REFUSED) {
  test(`TC-secrets-in-the-queue-06 the reason of a run in the cloud with no verdict on ${name} hides the value`, async () => {
    const { remote } = PROVIDERS.find((provider) => provider.name === name);
    const { api } = world({ remote, project: NAMED });
    const { clock, dir } = fresh();
    put(clock);

    const ran = await runCloud(['--cwd', api, '--', ...PYTEST], { clock, dir });

    assert.equal(ran.code, 125, ran.stderr.join('\n'));
    assert.match(ran.last, /^resources run: no verdict of the cloud: .*no user for <hidden>/);
    assert.ok(!logOf(ran).includes(SECRET));
    assert.deepEqual(leaksIn(dir), []);
  });
}
