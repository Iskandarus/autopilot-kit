import '../../support/temp.mjs';
import { NOW, SESSION, historyLines, inputOf, recordAt, runHook, world } from './support.mjs';
import assert from 'node:assert/strict';
import { closeSync, openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const EXAMPLES = [
  { name: 'pytest -q', command: 'pytest -q' },
  { name: 'cd api && pytest -q', command: 'cd api && pytest -q' },
  { name: 'pytest -q | tail -5', command: 'pytest -q | tail -5' },
  { name: 'PowerShell pytest -q', command: 'pytest -q', tool: 'PowerShell' },
];

for (const { name, command, tool } of EXAMPLES) {
  test(`TC-past-the-queue-01 ${name} leaves one past line of pytest -q at the fixed time`, async () => {
    const one = world();

    const written = await recordAt(one, inputOf(command, tool));

    const expected = { at: NOW, event: 'past', kind: 'pytest -q', repo: one.repo, project: 'example-sandbox', holder: SESSION };
    assert.deepEqual(historyLines(one.dir), [expected]);
    assert.deepEqual(written, [expected]);
  });

  test(`TC-past-the-queue-01 ${name} as the hook process exits 0 with nothing on stdout and stderr and one past line`, () => {
    const one = world();

    const ended = runHook(one, inputOf(command, tool));

    assert.deepEqual(ended, { code: 0, stdout: '', stderr: '' });
    const lines = historyLines(one.dir);
    assert.equal(lines.length, 1);
    assert.deepEqual({ ...lines[0], at: undefined }, { at: undefined, event: 'past', kind: 'pytest -q', repo: one.repo, project: 'example-sandbox', holder: SESSION });
    assert.ok(Number.isFinite(Date.parse(lines[0].at)));
  });
}

test('AC1 the past line is written at once while another process holds the lock of the queue', async () => {
  const one = world();
  const lock = join(one.dir, 'resources-in-use.json.lock');
  writeFileSync(lock, JSON.stringify({ pid: process.pid, nonce: '0123456789abcdef' }));
  const held = openSync(lock, 'r');
  try {
    const written = await recordAt(one, inputOf('pytest -q'));

    assert.equal(written.length, 1);
    assert.equal(historyLines(one.dir).length, 1);
  } finally {
    closeSync(held);
  }
});
