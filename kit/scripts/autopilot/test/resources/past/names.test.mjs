import '../../support/temp.mjs';
import { historyLines, inputOf, recordAt, runHook, world } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const EXAMPLES = [
  'git commit -m "pytest -q"',
  'grep -rn "pytest -q" docs',
  'echo pytest -q',
  'node scripts/autopilot/resources/resources.mjs run cpu -- pytest -q',
  'node scripts/autopilot/skill.mjs checks 7',
  'pytest -q tests/test_a.py',
  'ruff check .',
];

for (const command of EXAMPLES) {
  test(`TC-past-the-queue-02 ${command} writes no line`, async () => {
    const one = world();

    const written = await recordAt(one, inputOf(command));

    assert.deepEqual(written, []);
    assert.deepEqual(historyLines(one.dir), []);
  });

  test(`TC-past-the-queue-02 ${command} as the hook process exits 0 and writes no line`, () => {
    const one = world();

    const ended = runHook(one, inputOf(command));

    assert.deepEqual(ended, { code: 0, stdout: '', stderr: '' });
    assert.deepEqual(historyLines(one.dir), []);
  });
}
