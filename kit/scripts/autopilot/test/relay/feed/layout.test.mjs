import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { call, closeHarness, closing, finished, lead, runFeed } from './support.mjs';

let run;

afterEach(() => closeHarness(run));

const IDS = ['S1', 'S2', 'S3', 'S4', 'S5'];
const plan = (events, second = closing('batch_done', 2)) => [
  { closing: closing('batch_done', 0) },
  { closing: second, events },
  { closing: closing('batch_done', 0) },
  { closing: closing('batch_done', 0) },
  { closing: closing('batch_done', 0) },
];

const EVENTS = [
  lead('Taking the next task'),
  call('Agent', { description: 'Write the tests', model: 'sonnet', prompt: 'private brief' }),
  call('Bash', { command: 'npm test', description: 'Run the tests' }),
  call('mcp__github__get_issue', { arguments: { number: 1 } }),
  finished('Write the tests'),
];

test('TC-relay-live-view-01 the feed of the second session has the header, the Lead text, the tool lines, the finished agent and the footer in order', async () => {
  run = await runFeed({ sessions: plan(EVENTS), ids: IDS });
  const at = (needle, from = 0) => {
    const index = run.lines.findIndex((line, position) => position >= from && line.includes(needle));
    assert.notEqual(index, -1, `no line holds ${needle}`);
    return index;
  };
  const header = at('S2');
  assert.match(run.lines[header], /session 2 .*S2.*batch 3.*continue/);
  const text = at('Taking the next task', header);
  const agent = at('Write the tests', text + 1);
  assert.match(run.lines[agent], /sonnet/);
  const bash = at('Run the tests', agent + 1);
  const mcp = at('mcp__github__get_issue', bash + 1);
  const done = at('finished', mcp + 1);
  assert.match(run.lines[done], /completed.*Write the tests/);
  const footer = at('batch_done', done + 1);
  assert.match(run.lines[footer], /session 2 ended after 7 min .*batch_done.*next session/);
  assert.match(run.lines[at('S1')], /start/);
});

const VARIANTS = [
  { name: 'nothing_left', second: closing('nothing_left', 0), expected: /nothing_left.*waiting/, endWith: true },
  { name: 'stopped', second: closing('stopped', 0), expected: /stopped.*stopped/, endWith: true },
];

for (const { name, second, expected, endWith } of VARIANTS) {
  test(`TC-relay-live-view-01 the footer of a ${name} session names the next step`, async () => {
    run = await runFeed({ sessions: [{ closing: closing('batch_done', 1) }, { closing: second }], ids: IDS, endWith });
    const footers = run.lines.filter((line) => line.includes('ended after'));
    assert.match(footers[1], expected);
  });
}

test('TC-relay-live-view-01 the footer of a cut session says it was cut and why', async () => {
  run = await runFeed({ sessions: [{ closing: null }], ids: IDS });
  const footer = run.lines.find((line) => line.includes('ended after'));
  assert.match(footer, /cut: it ended without the closing line/);
});

test('TC-relay-live-view-08 only the finish of a Lead agent call is printed, with its description and status and never the summary', async () => {
  run = await runFeed({
    sessions: plan([
      call('Agent', { description: 'Write the tests', model: 'sonnet' }, {}, 'toolu_A'),
      finished('Used SECRET-E', 'completed', 'toolu_A'),
      finished('cd D:/x && curl $TOKEN', 'completed', 'toolu_bash'),
      finished('Agent SECRET-E again', 'completed', undefined),
      call('Agent', { description: 'Sub agent call' }, { parent_tool_use_id: 'toolu_A' }, 'toolu_S'),
      finished('SECRET-E', 'completed', 'toolu_S'),
    ]),
    ids: IDS,
  });
  const done = run.lines.filter((line) => line.includes('agent finished'));
  assert.equal(done.length, 1);
  assert.match(done[0], /Write the tests/);
  assert.match(done[0], /completed/);
  for (const hidden of ['SECRET-E', 'curl', '$TOKEN', 'cd D:/x']) assert.equal(run.text.includes(hidden), false, hidden);
});
