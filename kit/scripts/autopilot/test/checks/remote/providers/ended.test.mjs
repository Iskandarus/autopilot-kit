import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { runLines } from '../../../resources/history/lines.mjs';
import { readHistory, readState } from '../../../resources/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { fakeAws, remoteConfig, restoreRunner, runStep, tempLeft, twoCommits } from '../support.mjs';
import { FAKE, fakeProvider, removeFake } from './support.mjs';

const dir = process.env.AUTOPILOT_RESOURCES_DIR;
const MINUTE = 60 * 1000;
const broken = (message) => () => { throw new Error(message); };

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
  removeFake();
});

/** The step on the fake provider that answers as `script` says: its line, the text of its log, the provider's calls, the lines this run added to the places and the runs, and the places that stay. */
async function ranWith(script, { signals } = {}) {
  const fake = fakeProvider(script);
  previous = useConfig(validConfig(remoteConfig(FAKE)));
  const aws = fakeAws();
  const { root, a } = twoCommits();
  const [places, runs] = [readHistory(dir).length, runLines(dir).length];
  const stayed = readState(dir).map(({ key }) => key);
  const clock = fakeClock();
  const { code, stdout, json } = await runStep(['pytest -q', a], { root, clock, signals });
  assert.equal(stdout.split('\n').length, 2, stdout);
  assert.deepEqual([tempLeft(), aws.calls], [[], []]);
  return {
    code, json, fake, clock,
    log: readFileSync(json.log, 'utf8'),
    places: readHistory(dir).slice(places),
    runs: runLines(dir).slice(runs),
    left: readState(dir).filter(({ key }) => !stayed.includes(key)),
  };
}

const ENDED = ['fault', 'run', 'end'];

test('TC-check-providers-05 a run that throws is refused with its error and ended once', async () => {
  const { code, json, fake, log, left, runs } = await ranWith({ run: broken('it broke') });

  assert.deepEqual([code, json.ok, json.result, json.reason, json.exitCode, json.taskLeft], [1, false, 'refused', 'it broke', null, undefined]);
  assert.deepEqual([fake.calls, fake.endedWith], [ENDED, ['refused']]);
  assert.match(log, /=> pytest -q refused: it broke\n\n$/);
  assert.deepEqual([left, runs.at(-1).result], [[], 'noVerdict']);
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
  test(`TC-check-providers-05 a ${signal} during the run aborts it, ends it once and answers stopped`, async () => {
    const signals = new EventEmitter();
    let reason = null;
    const run = (given) => new Promise((resolve) => {
      given.signal.addEventListener('abort', () => {
        reason = given.signal.reason;
        resolve({ refused: 'the run was let go' });
      });
      signals.emit(signal);
    });

    const { code, json, fake, places, left } = await ranWith({ run }, { signals });

    assert.deepEqual([code, json.result, json.reason, json.stopped], [1, 'refused', `Stopped by ${signal} before the check ended.`, true]);
    assert.deepEqual([reason, fake.calls], [signal, ENDED]);
    assert.deepEqual([left, places.at(-1).event, places.at(-1).outcome], [[], 'ended', 'stopped']);
    assert.equal(signals.listenerCount(signal), 0);
  });
}

test('TC-check-providers-05 a name the end gives stands in taskLeft and keeps the place marked', async () => {
  const { code, json, fake, left } = await ranWith({ end: ['box-7'] });

  assert.deepEqual([code, json.result, json.taskLeft], [0, 'pass', 'box-7']);
  assert.deepEqual(fake.calls, ENDED);
  assert.deepEqual(left.map(({ resource, left: name, cloudTask }) => [resource, name, cloudTask]), [['cloud:fake/one', 'box-7', 'box-7']]);
});

test('TC-check-providers-05 an end that throws leaves the verdict of the run and writes its error into the log', async () => {
  for (const { run, result } of [{ run: { exitCode: 0, lines: ['ok'], readable: true }, result: 'pass' }, { run: { exitCode: 3, lines: ['no'], readable: true }, result: 'fail' }]) {
    const { json, fake, log, left } = await ranWith({ run, end: broken('no connection') });

    assert.deepEqual([json.result, json.exitCode, json.taskLeft], [result, run.exitCode, undefined]);
    assert.deepEqual(fake.calls, ENDED);
    assert.match(log, /no connection/);
    assert.deepEqual(left, []);
  }
});

test('TC-check-providers-05 a fault takes no place, starts nothing and ends nothing', async () => {
  const { code, json, fake, places, runs } = await ranWith({ fault: 'the command is too long' });

  assert.deepEqual([code, json.result, json.reason, json.capacity], [1, 'refused', 'the command is too long', null]);
  assert.deepEqual(fake.calls, ['fault']);
  assert.deepEqual([places, runs], [[], []]);
});

test('an end that throws after a run with no exit code names what the run had started and keeps its place', async () => {
  for (const run of [{ refused: 'the connection was lost' }, { timedOut: true, ranMs: 31 * MINUTE, lines: ['ok'] }]) {
    const { json, left } = await ranWith({ run, end: broken('no connection') });

    assert.equal(json.taskLeft, 'box-7');
    assert.deepEqual(left.map(({ left: name }) => name), ['box-7']);
  }
});

const startOnly = ({ starting }) => starting();
const startAgain = ({ starting, started }) => {
  starting();
  started('box-7');
  starting();
};

for (const { name, start, end, taskLeft, mayHaveStarted, left } of [
  { name: 'before any start', start: () => {}, end: [], left: [] },
  { name: 'after a start nothing named', start: startOnly, end: [], mayHaveStarted: true, left: ['the box of autopilot-example-sandbox'] },
  { name: 'after a start its end names', start: startOnly, end: ['box-8'], taskLeft: 'box-8', left: ['box-8'] },
  { name: 'after a start, with an end that throws too', start: startOnly, end: broken('no connection'), mayHaveStarted: true, left: ['the box of autopilot-example-sandbox'] },
  { name: 'after a start it named', end: [], left: [] },
  { name: 'after a second start nothing named', start: startAgain, end: ['box-7'], taskLeft: 'box-7', mayHaveStarted: true, left: ['box-7, the box of autopilot-example-sandbox'] },
]) {
  test(`a run that throws ${name} ${mayHaveStarted ? 'says that a container may run and keeps its place' : 'says only what its end named'}`, async () => {
    const { json, fake, left: kept } = await ranWith({ run: broken('it broke'), start, end });

    assert.deepEqual([json.result, json.reason, json.taskLeft], ['refused', 'it broke', taskLeft]);
    assert.deepEqual([json.taskMayHaveStarted, json.startedBy], mayHaveStarted ? [true, 'autopilot-example-sandbox'] : [undefined, undefined]);
    assert.deepEqual([fake.calls, kept.map(({ left: words }) => words)], [ENDED, left]);
  });
}

for (const { name, answer } of [{ name: 'nothing', answer: undefined }, { name: 'null', answer: null }, { name: 'a text', answer: 'box-7' }, { name: 'an object', answer: { left: ['box-7'] } }]) {
  test(`an end that answers ${name} is one that failed`, async () => {
    const refused = await ranWith({ run: { refused: 'the connection was lost' }, end: () => answer });
    const passed = await ranWith({ end: () => answer });

    assert.deepEqual([refused.json.taskLeft, refused.left.map(({ left }) => left)], ['box-7', ['box-7']]);
    assert.deepEqual([passed.json.result, passed.json.taskLeft, passed.left], ['pass', undefined, []]);
    for (const { log } of [refused, passed]) assert.match(log, /\(the run could not be ended: the provider answered with no list of what may still run\)/);
  });
}

test('the end comes while the temp folder is there and the place still holds', async () => {
  let seen = null;
  const end = ({ folder }) => {
    seen = [existsSync(folder), readState(dir).some(({ cloudTask, left }) => cloudTask === 'box-7' && left === undefined)];
    return [];
  };

  const { json } = await ranWith({ end });

  assert.deepEqual([json.result, seen], ['pass', [true, true]]);
});

const LONG_URL = `https://box.example/commit.tar.gz?credential=${'k'.repeat(600)}`;
const KEY_OF_TWO_LINES = 'credential=one\ncredential=two';
const thrown = (message) => { throw new Error(message); };
const refusedWith = (message) => ({ refused: message });

for (const { name, secret } of [{ name: 'a URL longer than a reason', secret: LONG_URL }, { name: 'a text of two lines', secret: KEY_OF_TWO_LINES }]) {
  for (const { way, answer } of [{ way: 'a refusal', answer: refusedWith }, { way: 'a throw', answer: thrown }]) {
    test(`${name} that the provider hid leaves no part of it in the reason of ${way}`, async () => {
      const run = ({ mask }) => {
        mask.hide(secret);
        return answer(`the box did not take ${secret} today`);
      };

      const { json, log, runs, places } = await ranWith({ run });

      assert.equal(json.reason, 'the box did not take <hidden> today');
      assert.match(log, /=> pytest -q refused: the box did not take <hidden> today\n\n$/);
      assert.ok(!JSON.stringify([json, log, runs, places]).includes('credential='));
    });
  }
}

for (const end of ['\n', '\r\n', '\n \n']) {
  test(`a reason and a capacity that end with ${JSON.stringify(end)} keep their last line`, async () => {
    const refused = await ranWith({ run: { refused: `connecting\nno route to the box${end}`, capacity: `spot${end}` } });
    const broke = await ranWith({ run: broken(`connecting\nno route to the box${end}`) });

    assert.deepEqual([refused.json.reason, refused.json.capacity, refused.runs.at(-1).capacity], ['no route to the box', 'spot', 'spot']);
    assert.equal(broke.json.reason, 'no route to the box');
    for (const { log } of [refused, broke]) assert.match(log, /=> pytest -q refused: no route to the box\n\n$/);
  });
}

for (const { name, answer, noRoom } of [
  { name: 'a refusal for want of room holds its reason', answer: { refused: 'all boxes are taken', noRoom: true }, noRoom: 'all boxes are taken' },
  { name: 'another refusal holds none', answer: { refused: 'the box is broken' }, noRoom: undefined },
  { name: 'a pass holds none', answer: { exitCode: 0, lines: ['12 passed'], readable: true, noRoom: true }, noRoom: undefined },
]) {
  test(`the finished line of ${name} in noRoom`, async () => {
    const { runs } = await ranWith({ run: answer });

    assert.deepEqual([runs.at(-1).event, runs.at(-1).noRoom], ['finished', noRoom]);
  });
}
