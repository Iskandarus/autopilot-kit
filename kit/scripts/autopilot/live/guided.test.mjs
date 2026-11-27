import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { guide, lineReader, onSignals, stepsFrom } from './guided.mjs';
import { STEPS } from './guided-steps.mjs';

const entry = (text) => ({ type: 'assistant', isSidechain: false, timestamp: '2026-10-26T10:00:00Z', message: { content: [{ type: 'text', text }] } });

function fakeWatch() {
  const calls = [];
  const saved = {};
  let sessions = 0;
  const watch = {
    startSession: ({ name, settings }) => {
      sessions += 1;
      calls.push(['start', name, settings]);
      return { id: `id-${sessions}`, name, cwd: 'W', transcript: 'T', window: { pid: 100 + sessions, line: 'L', startedAt: Date.now() }, exit: null, seen: {}, limitWrites: [] };
    },
    observe: () => ({ at: 'now', sinceStart: 1, exit: null, tree: [], terminals: [], windows: [], survivors: [], leftOver: [], entries: [entry('READY')] }),
    waitFor: async (session, test) => ({ ...watch.observe(session), met: Boolean(test(watch.observe(session))) }),
    endSession: async (session) => {
      calls.push(['end', session.name]);
      return { gone: true };
    },
    exitOf: async (session) => session.exit,
    commandLines: () => [],
    settingsFor: (exact) => (exact ? 'exact.json' : 'probe.json'),
    save: (file, data) => {
      saved[file] = data;
      return file;
    },
  };
  return { watch, calls, saved };
}

const answers = (...lines) => {
  const queue = [...lines];
  return async () => (queue.length > 0 ? queue.shift() : null);
};

test('every step is recorded with the note typed for it, and each end step ends its own session', async () => {
  const { watch, calls, saved } = fakeWatch();
  const printed = [];
  const finished = await guide({ ask: answers(...STEPS.map((step) => `note ${step.id}`)), print: (text) => printed.push(text), watch }).run(STEPS);
  assert.equal(finished, true);
  assert.deepEqual(Object.keys(saved), STEPS.map((step) => `owner-${step.id}.json`));
  for (const step of STEPS) assert.equal(saved[`owner-${step.id}.json`].note, `note ${step.id}`);
  assert.deepEqual(calls.filter(([kind]) => kind === 'start').map(([, name, settings]) => [name, settings]), [
    ['example-project spike 1', 'exact.json'], ...STEPS.filter((step) => step.end).map((step) => [`example-project spike ${step.id}`, 'probe.json']),
  ]);
  assert.equal(calls.filter(([kind]) => kind === 'end').length, 1 + STEPS.filter((step) => step.end).length);
  assert.ok(printed.some((line) => line.includes('Step 01-window')));
  assert.equal(saved['owner-05-exit.json'].exit, 'alive');
});

test('when the input ends the open session is ended and the run reports it stopped', async () => {
  const { watch, calls, saved } = fakeWatch();
  const finished = await guide({ ask: answers('none'), print: () => {}, watch }).run(STEPS);
  assert.equal(finished, false);
  assert.deepEqual(Object.keys(saved), ['owner-01-window.json']);
  assert.deepEqual(calls.at(-1), ['end', 'example-project spike 1']);
});

test('stopping the sitting ends the open session, waits for its end and opens no other', async () => {
  const { watch, calls } = fakeWatch();
  let finishEnd;
  watch.endSession = (session) => {
    calls.push(['end', session.name]);
    return new Promise((resolve) => { finishEnd = () => resolve({ gone: true }); });
  };
  let release;
  const typed = new Promise((resolve) => { release = resolve; });
  const run = guide({ ask: async () => { await typed; return 'note'; }, print: () => {}, watch });
  const running = run.run(STEPS);
  await new Promise((resolve) => { setImmediate(resolve); });
  let stopped = false;
  const stopping = run.stop().then(() => { stopped = true; });
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.deepEqual(calls.filter(([kind]) => kind === 'end'), [['end', 'example-project spike 1']]);
  assert.equal(stopped, false);
  finishEnd();
  await stopping;
  assert.equal(stopped, true);
  release();
  assert.equal(await running, false);
  assert.equal(calls.filter(([kind]) => kind === 'start').length, 1);
});

test('the first Ctrl+C ends the input only; a second Ctrl+C or a SIGTERM ends the open session before exiting', async () => {
  const events = [];
  const make = () => onSignals({
    run: { stop: async () => { events.push('stop'); } }, input: { destroy: () => events.push('destroy') }, print: () => {}, exit: (code) => events.push(`exit ${code}`),
  });
  const handle = make();
  await handle('SIGINT');
  assert.deepEqual(events, ['destroy']);
  await handle('SIGINT');
  assert.deepEqual(events, ['destroy', 'destroy', 'stop', 'exit 1']);
  events.length = 0;
  await make()('SIGTERM');
  assert.deepEqual(events, ['destroy', 'stop', 'exit 1']);
});

test('starting from a later step opens the session that step runs in first', () => {
  assert.deepEqual(stepsFrom(STEPS, '01-phone').map((step) => step.id), ['01-window', '01-phone', '01-window-message', ...STEPS.slice(4).map((step) => step.id)]);
  assert.deepEqual(stepsFrom(STEPS, '05-exit').map((step) => step.id), STEPS.slice(5).map((step) => step.id));
  assert.throws(() => stepsFrom(STEPS, '09-none'), /no step 09-none/);
});

test('the line reader hands out typed lines in order and null once the input ends', async () => {
  const input = new PassThrough();
  const ask = lineReader(input, new PassThrough());
  input.write('first\nsecond\n');
  assert.equal(await ask('> '), 'first');
  assert.equal(await ask('> '), 'second');
  const pending = ask('> ');
  input.end();
  assert.equal(await pending, null);
});
