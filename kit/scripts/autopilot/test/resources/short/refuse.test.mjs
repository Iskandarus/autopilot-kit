import { readState, setup } from '../support.mjs';
import { command } from './support.mjs';
import { cli, historyOnDisk } from '../../heavy/run/cli.mjs';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const KIND = 'a short place is not --exclusive, --shared or --alone';
const REFUSED = [
  ['cpu --short --exclusive', KIND],
  ['cpu --short --shared', KIND],
  ['cpu --short --alone', KIND],
  ['cpu --short --minutes 5', 'a short place is for at most 3 minutes, not 5'],
  ['cpu --short --minutes 3.5', 'a short place is for at most 3 minutes, not 3.5'],
  ['emulator-5554 --short', 'only cpu has short places, not emulator-5554'],
  ['cpu --alone --shared', 'a place is --alone or --shared, not both'],
  ['mouse-keyboard --alone', 'only cpu has places that stand alone, not mouse-keyboard'],
];

async function refused(argv, reason) {
  let started = 0;
  const run = cli(argv, { deps: { launch: () => { started += 1; } } });
  assert.equal(await run.run(), 2);
  assert.equal(run.err.length, 1);
  assert.ok(run.err[0].endsWith(`: ${reason}`), run.err[0]);
  assert.equal(started, 0);
  assert.deepEqual(existsSync(run.dir) ? readdirSync(run.dir) : [], []);
  assert.deepEqual([historyOnDisk(run), run.lessons.list()], [{}, []]);
}

for (const [line, reason] of REFUSED) {
  for (const [name, tail] of [['join', []], ['run', ['--', 'node', '-e', '1']]]) {
    test(`TC-short-runs-beside-heavy-05 ${name} ${line} is refused with exit 2 and joins nothing`, () => refused([name, ...line.split(' '), ...tail], reason));
  }
}

test('TC-short-runs-beside-heavy-05 run cpu --short --run of a catalogue check is refused with exit 2 and joins nothing', () => refused(['run', 'cpu', '--short', '--run', 'node --test'], '--short and --run cannot be given together'));

const ACCEPTED = [
  ['cpu --short', { minutes: 3, exclusive: false, short: true, alone: undefined }],
  ['cpu --short --minutes 3', { minutes: 3, exclusive: false, short: true, alone: undefined }],
  ['cpu --alone --exclusive', { minutes: 30, exclusive: true, short: undefined, alone: true }],
];

const kindOf = ({ minutes, exclusive, short, alone }) => ({ minutes, exclusive, short, alone });

for (const [line, stored] of ACCEPTED) {
  test(`TC-short-runs-beside-heavy-05 join and run accept ${line} and store its kind`, async () => {
    const parts = setup();
    assert.equal((await command(['join', ...line.split(' ')], parts)).code, 0);
    assert.deepEqual(readState(parts.dir).map(kindOf), [stored]);

    let place;
    const run = cli(['run', ...line.split(' '), '--', 'node', '-e', '1'], {
      deps: {
        launch: () => {
          [place] = readState(run.dir);
          setImmediate(() => run.child.emit('exit', 0));
          return run.child;
        },
      },
    });
    assert.equal(await run.run(), 0);
    assert.deepEqual(kindOf(place), stored);
  });
}
