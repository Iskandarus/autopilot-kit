import '../../support/temp.mjs';
import { NOW, blockMonth, historyLines, inputOf, recordAt, runHook, world } from './support.mjs';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const monthOf = (ms) => new Date(ms).toISOString().slice(0, 7);

/** The months a hook process started now may write to: this one and the next, should the month turn during the test. */
const monthsNear = () => [...new Set([monthOf(Date.now()), monthOf(Date.now() + 24 * 60 * 60 * 1000), NOW.slice(0, 7)])];

const EXAMPLES = [
  { name: 'stdin that is not JSON', arrange: () => world(), text: 'pytest -q' },
  { name: 'no autopilot.config.json', arrange: () => world({ config: null }), text: inputOf('pytest -q') },
  {
    name: 'a month file that cannot be opened',
    arrange: () => {
      const one = world();
      for (const month of monthsNear()) blockMonth(one.dir, month);
      return one;
    },
    text: inputOf('pytest -q'),
  },
];

const namesIn = (dir) => readdirSync(join(dir, 'resources-history'), { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);

for (const { name, arrange, text } of EXAMPLES) {
  test(`TC-past-the-queue-03 ${name}: the hook exits 0, prints nothing and writes nothing`, () => {
    const one = arrange();

    const ended = runHook(one, text);

    assert.deepEqual(ended, { code: 0, stdout: '', stderr: '' });
    assert.deepEqual(historyLines(one.dir), []);
  });

  test(`TC-past-the-queue-03 ${name}: the hook called in the process throws nothing and writes nothing`, async () => {
    const one = arrange();

    const written = await recordAt(one, text);

    assert.deepEqual(written, []);
    assert.deepEqual(historyLines(one.dir), []);
  });
}

test('TC-past-the-queue-03 a month file that cannot be opened leaves no other file in the history folder', async () => {
  const one = EXAMPLES[2].arrange();

  runHook(one, inputOf('pytest -q'));
  await recordAt(one, inputOf('pytest -q'));

  assert.deepEqual(namesIn(one.dir), []);
});
