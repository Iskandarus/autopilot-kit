import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { startedRun } from '../../journal/support.mjs';

const SESSION = 'CLAUDE_CODE_SESSION_ID';
const before = process.env[SESSION];
const line = (writer) => `- ${writer}: session S1 ended with the closing line but without log handoff; the next session rotates its notes first`;

let run;

afterEach(async () => {
  if (before === undefined) delete process.env[SESSION];
  else process.env[SESSION] = before;
  await run.close();
});

async function missingAtStartOfS2(lines) {
  process.env[SESSION] = 'S1';
  run = await startedRun();
  appendFileSync(run.journal, `\n${lines.join('\n\n')}\n`);
  process.env[SESSION] = 'S2';
  return (await run.start()).handoffMissing;
}

test('TC-run-host-names-04 start of S2 names S1 once from the line of a host', async () => {
  assert.deepEqual(await missingAtStartOfS2([line('host')]), ['S1']);
});

for (const [name, lines, missing] of [
  ['only the line of relay', [line('relay')], []],
  ['only the line of host', [line('host')], ['S1']],
  ['both lines', [line('host'), line('relay')], ['S1']],
]) {
  test(`TC-drop-the-old-host-names-04 start of S2 reads ${name} as ${JSON.stringify(missing)}`, async () => {
    assert.deepEqual(await missingAtStartOfS2(lines), missing);
  });
}
