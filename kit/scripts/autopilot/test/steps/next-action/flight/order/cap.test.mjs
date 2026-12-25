import { begun, ended, launched, pushed, round, runFlight, started, worked } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const passOf = (minute, agent) => [launched(minute), ...worked(minute, agent)];
const TWO_USED = [begun(), ...passOf(2, 'a1'), pushed(4), round(5), ...passOf(6, 'a2'), pushed(8), round(9), ...passOf(10, 'a3'), pushed(12), round(13)];
const THREE_USED = [...TWO_USED, ...passOf(14, 'a4'), pushed(16)];
const AFTER = {
  'a begin': (minute) => begun(minute),
  'a launch': (minute) => launched(minute),
  'a start': (minute) => started(minute, 'a9'),
  'an end': (minute) => ended(minute, 'a9'),
  'a push': (minute) => pushed(minute),
};
const NAMES = Object.keys(AFTER);
const TAILS = [[], ...NAMES.map((one) => [one]), ...NAMES.flatMap((one) => NAMES.map((two) => [one, two])), ['a launch', 'a start', 'an end'], ['a begin', 'a launch', 'a start'], ['a start', 'an end', 'a begin']];

const actionAfter = (history, tail) => runFlight({ events: [...history, ...tail.map((name, index) => AFTER[name](20 + index))] });
const isAtWork = (tail) => tail.includes('a start') && !tail.slice(tail.indexOf('a start')).includes('an end') && !tail.includes('an end');
const said = (tail) => tail.join(', ') || 'nothing';

test('no order of events after 3 used rounds names the author while the owner has not acted', async () => {
  for (const tail of TAILS) {
    const { named } = await actionAfter(THREE_USED, tail);
    assert.notEqual(named[0], 'author', said(tail));
    if (isAtWork(tail)) assert.deepEqual(named, ['wait', 'core'], said(tail));
  }
});

test('no order of events after the third round names the author once a launch, a start or an end is recorded', async () => {
  for (const tail of TAILS) {
    const { named } = await actionAfter(TWO_USED, tail);
    const worked = ['a launch', 'a start', 'an end', 'a push'].some((name) => tail.includes(name) && tail.lastIndexOf('a begin') < tail.indexOf(name));
    if (worked) assert.notEqual(named[0], 'author', said(tail));
    if (isAtWork(tail)) assert.deepEqual(named, ['wait', 'core'], said(tail));
  }
  assert.deepEqual((await actionAfter(TWO_USED, [])).named, ['author', 'core']);
  assert.deepEqual((await actionAfter(TWO_USED, ['a begin'])).named, ['author', 'core']);
});

test('no order of events of a first pass names the author while an agent may be at work', async () => {
  for (const tail of TAILS.filter((names) => names.includes('a start') || names.includes('a launch'))) {
    const { named } = await actionAfter([begun()], tail);
    if (isAtWork(tail) || tail.at(-1) === 'a launch') assert.notEqual(named[0], 'author', said(tail));
  }
});
