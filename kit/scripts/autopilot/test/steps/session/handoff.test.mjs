import { HOME, mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { projectName } from '../../../analyze/read/folders.mjs';
import { steps } from '../../../skill.mjs';
import { logEvent } from '../../../run/events.mjs';
import { startJournal } from '../../../run/journal.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

const SESSION = 'S1';

const usage = (cacheRead, cacheCreation = 0) => ({ input_tokens: 2, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheCreation, output_tokens: 40 });

const lead = (cacheRead, cacheCreation) => ({ type: 'assistant', isSidechain: false, message: { model: 'claude-opus-5-5', usage: usage(cacheRead, cacheCreation) } });

const lineOf = (entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry));

function sandbox(entries) {
  const github = fakeGitHub();
  const context = mainFolder();
  const journal = startJournal(context.root);
  logEvent(context.root, 'session_start', {}, journal);
  const projects = join(HOME, '.claude', 'projects', projectName(dirname(github.commonDir)));
  mkdirSync(projects, { recursive: true });
  if (entries) writeFileSync(join(projects, `${SESSION}.jsonl`), `${entries.map(lineOf).join('\n')}\n`);
  return { context, journal };
}

const decide = (context, ...args) => steps.continue(context, args);

let previous;

const withHandoff = (handoffTokens) => useConfig(validConfig({ ...sandboxConfig(), ...(handoffTokens === undefined ? {} : { handoffTokens }) }));

const answerWith = async (entries, variable, args = ['begun=1', 'next=1']) => {
  if (variable === undefined) delete process.env.AUTOPILOT_HANDOFF_TOKENS;
  else process.env.AUTOPILOT_HANDOFF_TOKENS = variable;
  return decide(sandbox(entries).context, ...args);
};

beforeEach(() => {
  process.env.CLAUDE_CODE_SESSION_ID = SESSION;
  delete process.env.AUTOPILOT_HANDOFF_TOKENS;
  previous = undefined;
});

afterEach(() => {
  delete process.env.AUTOPILOT_HANDOFF_TOKENS;
  if (previous) useConfig(previous);
});

test('TC-handoff-by-context-01 the Lead context decides instead of the count: below the threshold it goes on, at it the session hands off, and a compaction still stops it', async () => {
  const below = await decide(sandbox([lead(140000, 9997)]).context, 'begun=5', 'next=1');
  const at = await decide(sandbox([lead(140000, 9998)]).context, 'begun=1', 'next=1');
  const { context, journal } = sandbox([lead(99998)]);
  logEvent(context.root, 'compaction', {}, journal);
  const compacted = await decide(context, 'begun=1', 'next=1');

  assert.deepEqual(below, { ok: true, continue: true, reason: 'small', ask: false, context: 149999, threshold: 150000, source: 'default' });
  assert.deepEqual(at, { ok: true, continue: false, reason: 'context', ask: false, context: 150000, threshold: 150000, source: 'default' });
  assert.deepEqual([compacted.continue, compacted.reason, compacted.context], [false, 'compaction', 100000]);
});

test('TC-handoff-by-context-02 the context is the last Lead request, past sidechain, synthetic, user and system entries and megabytes of other lines', async () => {
  const filler = { type: 'attachment', content: 'x'.repeat(4096) };
  const entries = [
    lead(300000),
    ...Array.from({ length: 300 }, () => filler),
    lead(119998),
    ...Array.from({ length: 600 }, () => filler),
    { type: 'assistant', isSidechain: true, message: { model: 'claude-sonnet-5-5', usage: usage(400000) } },
    { type: 'assistant', isApiErrorMessage: true, message: { model: '<synthetic>', usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } },
    { type: 'user', message: { role: 'user', content: 'go on' } },
    { type: 'system', subtype: 'turn_duration' },
    '{"type":"assistant","message":{"usage":',
  ];

  const answer = await decide(sandbox(entries).context, 'begun=1', 'next=1');

  assert.equal(answer.context, 120000);
  assert.equal(answer.continue, true);
});

test('TC-handoff-by-context-03 AUTOPILOT_HANDOFF_TOKENS sets the threshold, and without it the threshold is 150000', async () => {
  const { context } = sandbox([lead(60000)]);

  process.env.AUTOPILOT_HANDOFF_TOKENS = '50000';
  const lowered = await decide(context, 'begun=1', 'next=1');
  delete process.env.AUTOPILOT_HANDOFF_TOKENS;
  const plain = await decide(context, 'begun=1', 'next=1');

  assert.deepEqual([lowered.ok, lowered.continue, lowered.reason, lowered.threshold, lowered.source], [true, false, 'context', 50000, 'env']);
  assert.deepEqual([plain.continue, plain.threshold, plain.source], [true, 150000, 'default']);
});

test('TC-handoff-by-context-04 a threshold that is not a whole number above 0 is refused', async () => {
  const { context } = sandbox([lead(60000)]);

  for (const value of ['0', '-1', '1.5', 'lots', '']) {
    process.env.AUTOPILOT_HANDOFF_TOKENS = value;
    const answer = await decide(context, 'begun=1', 'next=1');

    assert.equal(answer.ok, false, `"${value}"`);
    assert.match(answer.reason, /AUTOPILOT_HANDOFF_TOKENS/);
    assert.equal(answer.continue, undefined);
  }
});

test('TC-handoff-by-context-05 with no session id, no transcript or no usage the count of 5 decides and the answer says why', async () => {
  const cases = [
    { fallback: 'no session id', setUp: () => { delete process.env.CLAUDE_CODE_SESSION_ID; return sandbox([lead(400000)]); } },
    { fallback: 'no transcript', setUp: () => { process.env.CLAUDE_CODE_SESSION_ID = SESSION; return sandbox(); } },
    { fallback: 'no usage', setUp: () => { process.env.CLAUDE_CODE_SESSION_ID = SESSION; return sandbox([{ type: 'user', message: { role: 'user', content: '/autopilot start' } }, { type: 'assistant', message: { model: 'claude-opus-5-5', content: [] } }]); } },
  ];

  for (const { fallback, setUp } of cases) {
    const { context } = setUp();
    const four = await decide(context, 'begun=4', 'next=1');
    const five = await decide(context, 'begun=5', 'next=1');

    assert.deepEqual(four, { ok: true, continue: true, reason: 'small', ask: false, context: null, fallback, threshold: 150000, source: 'default' });
    assert.deepEqual([five.continue, five.reason, five.context, five.fallback], [false, 'size', null, fallback]);
  }
});

test('TC-handoff-per-project-01 the value of the project is the threshold whatever the variable holds', async () => {
  previous = withHandoff(80000);
  const at = await answerWith([lead(89998)], '150000');
  const below = await answerWith([lead(79997)], '150000');
  useConfig(validConfig({ ...sandboxConfig(), handoffTokens: 300000 }));
  const above = await answerWith([lead(199998)], '50000');

  assert.deepEqual(at, { ok: true, continue: false, reason: 'context', ask: false, context: 90000, threshold: 80000, source: 'config' });
  assert.deepEqual([below.continue, below.reason, below.context, below.threshold, below.source], [true, 'small', 79999, 80000, 'config']);
  assert.deepEqual([above.continue, above.context, above.threshold, above.source], [true, 200000, 300000, 'config']);
});

test('TC-handoff-per-project-02 without a project value the variable then 150000 decide, and the rest of the rule is unchanged', async () => {
  previous = withHandoff();
  const env = await answerWith([lead(59998)], '50000');
  const small = await answerWith([lead(149997)]);
  const large = await answerWith([lead(149998)]);
  const noId = await (async () => { delete process.env.CLAUDE_CODE_SESSION_ID; return answerWith([lead(400000)], undefined, ['begun=5', 'next=1']); })();
  process.env.CLAUDE_CODE_SESSION_ID = SESSION;
  useConfig(validConfig({ ...sandboxConfig(), handoffTokens: 80000 }));
  const compacted = sandbox([lead(100)]);
  logEvent(compacted.context.root, 'compaction', {}, compacted.journal);
  const compaction = await decide(compacted.context, 'begun=1', 'next=1');
  const owner = await decide(sandbox([lead(100)]).context, 'begun=1', 'next=1', 'ownerAskedHandoff');

  assert.deepEqual([env.continue, env.reason, env.threshold, env.source], [false, 'context', 50000, 'env']);
  assert.deepEqual([small.continue, small.threshold, small.source], [true, 150000, 'default']);
  assert.deepEqual([large.continue, large.reason, large.source], [false, 'context', 'default']);
  assert.deepEqual([noId.fallback, noId.context, noId.threshold, noId.source, noId.continue, noId.reason], ['no session id', null, 150000, 'default', false, 'size']);
  assert.equal(compaction.reason, 'compaction');
  assert.equal(owner.reason, 'owner');
});

test('TC-handoff-per-project-04 a bad variable is refused only when the project sets no value', async () => {
  previous = withHandoff();
  for (const value of ['lots', '0', '-1', '1.5', '']) {
    const answer = await answerWith([lead(60000)], value);

    assert.equal(answer.ok, false, `"${value}"`);
    assert.match(answer.reason, /AUTOPILOT_HANDOFF_TOKENS/);
    assert.equal(answer.continue, undefined);
  }
  useConfig(validConfig({ ...sandboxConfig(), handoffTokens: 80000 }));
  const answer = await answerWith([lead(60000)], 'lots');

  assert.deepEqual([answer.ok, answer.threshold, answer.source], [true, 80000, 'config']);
});
