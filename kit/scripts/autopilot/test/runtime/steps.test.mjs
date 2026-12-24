import { HOME } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { projectName } from '../../analyze/read/folders.mjs';
import { useConfig } from '../../config/active.mjs';
import { validConfig } from '../../config/load.mjs';
import { sessionData } from '../../owner/ask.mjs';
import { sessionsOf } from '../../run/in-flight/tasks.mjs';
import { steps } from '../../skill.mjs';
import { sandboxConfig } from '../config/support.mjs';
import { startedRun } from '../journal/support.mjs';
import { FAKE, addFake, removeFake, restoreSession, sessionIs } from './support.mjs';

let run;
let previous;

beforeEach(() => {
  run = null;
  previous = null;
});

afterEach(async () => {
  try {
    await run?.close();
  } finally {
    useConfig(previous);
    removeFake();
    restoreSession();
  }
});

async function startWith(runtime) {
  previous = useConfig(validConfig({ ...sandboxConfig(), ...(runtime === undefined ? {} : { runtime }) }));
  run = await startedRun();
  return readFileSync(run.events, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).find(({ event }) => event === 'session_start');
}

function transcriptOf(session, tokens) {
  const folder = join(HOME, '.claude', 'projects', projectName(dirname(run.github.commonDir)));
  const usage = { input_tokens: 2, cache_read_input_tokens: tokens - 1002, cache_creation_input_tokens: 1000, output_tokens: 40 };
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${session}.jsonl`), `${JSON.stringify({ type: 'assistant', isSidechain: false, message: { model: 'claude-opus-5-5', usage } })}\n`);
}

const goOn = () => steps.continue(run.context, ['begun=1', 'next=1']);

for (const runtime of [undefined, 'claude-code']) {
  test(`TC-runtime-session-01 with runtime ${runtime ?? 'unset'} start logs the session of the variable and continue reads the context of its transcript`, async () => {
    sessionIs('S1');
    const started = await startWith(runtime);
    transcriptOf('S1', 100000);

    const answer = await goOn();

    assert.equal(started.session, 'S1');
    assert.deepEqual([answer.ok, answer.continue, answer.context, answer.reason], [true, true, 100000, 'small']);
  });
}

test('TC-runtime-session-03 with a runtime of another name start and continue take the session and the context from it, not from the variable', async () => {
  sessionIs('S1');
  const asked = addFake();
  const started = await startWith(FAKE);
  transcriptOf('S1', 100000);

  const answer = await goOn();

  assert.equal(started.session, 'F1');
  assert.deepEqual([answer.context, answer.reason], [42, 'small']);
  assert.deepEqual(asked, ['F1']);
});

test('TC-runtime-session-03 the events of the owner and the sessions of the run name the session of that runtime', async () => {
  sessionIs('S1');
  addFake();
  await startWith(FAKE);

  assert.deepEqual(sessionData(), { session: 'F1' });
  assert.deepEqual(sessionsOf(run.journal), ['F1']);
});

for (const id of [undefined, '']) {
  test(`TC-runtime-session-04 with the variable ${id === undefined ? 'unset' : 'empty'} session_start has no session and continue answers no session id`, async () => {
    sessionIs(id);
    const started = await startWith(undefined);

    const answer = await goOn();

    assert.equal(Object.hasOwn(started, 'session'), false);
    assert.deepEqual([answer.context, answer.fallback], [null, 'no session id']);
  });
}
