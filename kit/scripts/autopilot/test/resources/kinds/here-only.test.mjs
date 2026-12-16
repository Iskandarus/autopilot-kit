import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { kindsOf } from '../../../heavy/history/kinds.mjs';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { runCloud } from '../in-cloud/support.mjs';
import { children, finishedIn, runHere } from '../local-limit/support.mjs';
import { DAY, FLUTTER, MINUTE, entriesOf, kinds, kindsWorld, seed } from './support.mjs';

afterEach(() => restoreRunner());

const EMULATOR = { kind: FLUTTER, ago: 3 * DAY, result: 'passed', ms: 8 * MINUTE, why: 'needs the emulator' };
const FLUTTER_RUN = ['--', 'flutter', 'test', 'app/test/'];

const cloudDeps = ({ clock, dir }) => ({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });

test('TC-record-of-kinds-04 a kind run with --why 3 days ago runs here past 5 min with no --why, names the reason and its age, and kinds shows it as here only', async () => {
  const world = kindsWorld();
  seed(world, [EMULATOR]);
  const fake = fakeAws({ clock: world.clock });
  const kids = children(world.clock, [{ pid: 777, exitAt: 12 * MINUTE, code: 0 }]);

  const { code, err } = await runHere(FLUTTER_RUN, { cwd: world.root, ...world, kids });

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(kids.ended, []);
  assert.deepEqual(fake.calls, []);
  assert.equal(err.length, 1, err.join('\n'));
  assert.ok(err[0].includes('needs the emulator') && err[0].includes('3 days ago'), err[0]);
  assert.equal(finishedIn(world.dir).filter((line) => line.why === undefined).length, 1);
  const { stdout } = await kinds([], { cwd: world.root, ...world });
  assert.ok(stdout.includes('here only: needs the emulator'), stdout);
  const [entry] = await entriesOf({ cwd: world.root, ...world });
  assert.deepEqual([entry.hereOnly.why, entry.propose], ['needs the emulator', 'here']);
});

test('TC-record-of-kinds-04 run cloud of it with no --why exits 2 naming the reason, and with --why it goes and its line holds the reason', async () => {
  const world = kindsWorld();
  seed(world, [EMULATOR]);
  const fake = fakeAws({ clock: world.clock });

  const refused = await runCloud(['--cwd', world.root, ...FLUTTER_RUN], { clock: world.clock, ...cloudDeps(world) });

  assert.equal(refused.code, 2, refused.stderr.join('\n'));
  assert.deepEqual(fake.calls, []);
  assert.ok(refused.last.includes('needs the emulator') && refused.last.includes('--why "<reason>"'), refused.last);

  const sent = await runCloud(['--why', 'the emulator is in the image now', '--cwd', world.root, ...FLUTTER_RUN], { clock: world.clock, ...cloudDeps(world) });

  assert.equal(sent.code, 0, sent.stderr.join('\n'));
  const cloud = finishedIn(world.dir).find((line) => line.resource?.startsWith('cloud:'));
  assert.deepEqual([cloud.result, cloud.why], ['passed', 'the emulator is in the image now']);
});

test('TC-record-of-kinds-04 after the cloud verdict the proposal is worked out from the times again, and after 14 days and 1 s the reason no longer stands', () => {
  const now = 100 * DAY;
  const line = (ago, extra) => ({ at: new Date(now - ago).toISOString(), kind: FLUTTER, machine: 'm', resource: 'cpu', result: 'passed', ms: 8 * MINUTE, ...extra });
  const why = line(3 * DAY, { why: 'needs the emulator' });
  const verdict = line(DAY, { machine: 'aws/x', resource: 'cloud:aws', ms: 4 * MINUTE });

  const [after] = kindsOf([why, verdict], { limitMs: 5 * MINUTE, now });
  const [late] = kindsOf([line(14 * DAY + 1000, { why: 'needs the emulator' }), line(DAY, { ms: 6 * MINUTE })], { limitMs: 5 * MINUTE, now });

  assert.deepEqual([after.hereOnly, after.propose], [null, 'cloud']);
  assert.deepEqual([late.hereOnly, late.propose], [null, 'cloud']);
});

test('TC-record-of-kinds-04 run cloud of a kind recorded as here only goes with no --why when the project has no limit here', async () => {
  const world = kindsWorld({ change: (raw) => { raw.checks.localLimitMinutes = false; } });
  seed(world, [EMULATOR]);
  fakeAws({ clock: world.clock });

  const sent = await runCloud(['--cwd', world.root, ...FLUTTER_RUN], { clock: world.clock, ...cloudDeps(world) });

  assert.equal(sent.code, 0, sent.stderr.join('\n'));
  assert.ok(finishedIn(world.dir).some((line) => line.resource?.startsWith('cloud:')));
});
