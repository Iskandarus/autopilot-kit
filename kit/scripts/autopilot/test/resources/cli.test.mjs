import { queueFolder, readHistory, readState } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from '../../resources/resources.mjs';

async function cli(dir, argv) {
  const out = [];
  const err = [];
  const code = await main(argv, { dir, watch: null, out: (text) => out.push(text), err: (text) => err.push(text) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

test('join prints the place it holds, list shows it, and release by holder and resource ends it as failed', async () => {
  const dir = queueFolder();
  const joined = await cli(dir, ['join', 'cpu', '--shared', '--holder', 'kit-1', '--agent', 'core', '--what', 'a few tests', '--minutes', '5']);
  assert.equal(joined.code, 0, joined.err);
  const place = JSON.parse(joined.out);
  assert.deepEqual([place.resource, place.exclusive, place.state, place.minutes], ['cpu', false, 'holding', 5]);

  const listed = await cli(dir, ['list', '--json']);
  assert.deepEqual(JSON.parse(listed.out).map((row) => [row.key, row.position, row.waitMs]), [[place.key, 1, null]]);
  assert.match((await cli(dir, ['list'])).out, /^cpu {2}1 {2}holding {2}shared {2}kit-1 \/ core {2}since .* a few tests {2}key /);

  const released = await cli(dir, ['release', '--holder', 'kit-1', '--resource', 'cpu', '--outcome', 'failed']);
  assert.deepEqual([released.code, JSON.parse(released.out)], [0, { ended: [place.key] }]);
  assert.deepEqual(readState(dir), []);
  assert.equal(readHistory(dir).at(-1).outcome, 'failed');
});

test('a release that names no place exits 1, and a wrong command line exits 2 with the reason', async () => {
  const dir = queueFolder();
  assert.equal((await cli(dir, ['release', '--key', 'cpu|nobody|x||0'])).code, 1);
  const cases = [
    [['dance'], /unknown command dance/],
    [['run', 'cpu'], /run takes the command after --/],
    [['join'], /name the resource/],
    [['join', 'cpu', '--minutes', 'soon'], /--minutes takes a positive number/],
    [['release', '--outcome', 'great', '--key', 'k'], /--outcome is one of done, failed, stopped$/],
    [['leave'], /name the place with --key/],
  ];
  for (const [argv, reason] of cases) {
    const result = await cli(dir, argv);
    assert.equal(result.code, 2, argv.join(' '));
    assert.match(result.err, reason);
  }
});
