process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { missingHandoffNote } from '../../run/handoff/missing.mjs';
import { startedRun } from './support.mjs';

let run;
let before;

afterEach(async () => {
  if (before === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
  else process.env.CLAUDE_CODE_SESSION_ID = before;
  await run.close();
});

const as = (session) => { process.env.CLAUDE_CODE_SESSION_ID = session; };

async function afterFirstSession() {
  before = process.env.CLAUDE_CODE_SESSION_ID;
  as('S1');
  run = await startedRun();
  appendFileSync(run.journal, `\n${missingHandoffNote('S1')}\n`);
}

test('TC-closing-line-anywhere-07 start names the session a host noted as without handoff, read before the new session_start is logged', async () => {
  await afterFirstSession();
  as('S2');

  const second = await run.start();

  assert.deepEqual(second.handoffMissing, ['S1']);
  assert.equal(second.handoffMissing.includes('S2'), false);
});

test('TC-closing-line-anywhere-07 start names nothing when the session handed off', async () => {
  await afterFirstSession();
  await run.handoff();
  as('S2');
  const handed = await run.start();

  assert.deepEqual(handed.handoffMissing, []);
});

test('TC-closing-line-anywhere-07 start names nothing when the journal holds no line of a host', async () => {
  before = process.env.CLAUDE_CODE_SESSION_ID;
  as('S1');
  run = await startedRun();
  as('S2');

  assert.deepEqual((await run.start()).handoffMissing, []);
});

test('TC-closing-line-anywhere-07 a rotatedLate handoff logged by S2 clears S1 and is not S2 own handoff', async () => {
  await afterFirstSession();
  as('S2');
  assert.deepEqual((await run.start()).handoffMissing, ['S1']);
  await run.handoff({ rotatedLate: true });
  appendFileSync(run.journal, `\n${missingHandoffNote('S2')}\n`);
  as('S3');

  const third = await run.start();

  assert.deepEqual(third.handoffMissing, ['S2']);
});
