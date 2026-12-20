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

for (const [name, lines] of [
  ['the line of a host', [line('host')]],
  ['the line of an older host', [line('relay')]],
  ['both lines', [line('host'), line('relay')]],
]) {
  test(`TC-run-host-names-04 start of S2 names S1 once from ${name}`, async () => {
    process.env[SESSION] = 'S1';
    run = await startedRun();
    appendFileSync(run.journal, `\n${lines.join('\n\n')}\n`);
    process.env[SESSION] = 'S2';

    assert.deepEqual((await run.start()).handoffMissing, ['S1']);
  });
}
