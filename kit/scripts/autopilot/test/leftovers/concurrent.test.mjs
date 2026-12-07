import { machine, runAsync, TEMP } from './support.mjs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';

const ROUNDS = 20;

test('TC-leftovers-command-05 two adds started together keep both entries and leave only the ledger', async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    const m = machine();
    const adds = ['a', 'b'].map((name) => runAsync(m.dir, ['add', `${TEMP}/${name}`, '--holder', name, '--agent', 'x', '--project', 'p']));
    const results = await Promise.all(adds);
    for (const result of results) {
      assert.equal(result.code, 0, result.err);
      assert.doesNotMatch(result.err, /EPERM|EBUSY|EACCES/);
    }
    assert.deepEqual(m.read().map((e) => e.path).sort(), ['a', 'b'].map((name) => resolve(TEMP, name)).sort());
    assert.deepEqual(m.files(), ['leftovers.json']);
  }
});
