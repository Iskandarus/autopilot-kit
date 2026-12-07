process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, test } from 'node:test';
import { relatedDecisions } from '../../run/decisions/related.mjs';
import { steps } from '../../skill.mjs';
import { startedRun } from '../journal/support.mjs';

let run;

afterEach(() => run.close());

const SKILL = join(dirname(fileURLToPath(import.meta.url)), '../../../../.claude/skills/autopilot/SKILL.md');
const UNINSTALL = 'Never run flutter integration test on the emulator, it uninstalls the app';
const QUESTION = 'May the flutter integration test run on the emulator?';
const NINE = 'alpha bravo charlie delta echoes foxtrot golfer hotel india';
const fileOf = (role) => join(run.folder, 'decisions', `${role}.md`);
const archiveOf = (role) => join(run.folder, 'decisions', 'archive', `${role}.md`);

function archive(role, text) {
  mkdirSync(join(run.folder, 'decisions', 'archive'), { recursive: true });
  writeFileSync(archiveOf(role), text);
}

test('TC-decisions-archive-04 ask refuses a question that repeats a decision moved to the archive, naming it', async () => {
  run = await startedRun('2026-12-07T10:00:00.000Z');
  writeFileSync(fileOf('qa'), `- ${UNINSTALL}\n${Array.from({ length: 39 }, (_, index) => `- filler ${index}\n`).join('')}`);
  await steps.decide(run.context, ['new', '--for', 'qa']);
  assert.ok(readFileSync(archiveOf('qa'), 'utf8').includes(UNINSTALL));
  const args = ['7012', QUESTION];

  const refused = await steps.ask(run.context, args);

  assert.equal(refused.ok, false);
  assert.deepEqual(refused.decisions, [UNINSTALL]);
  assert.match(refused.reason, /^a decisions file has entries that share words/);
  assert.deepEqual(run.github.comments, []);
  assert.deepEqual(run.service.state.questions, []);

  const read = await steps.ask(run.context, [...args, '--decisions-read']);

  assert.equal(read.ok, true);
  assert.equal(run.github.comments.length, 1);
  assert.equal(run.service.state.questions.length, 1);
});

test('TC-decisions-archive-04 an archive that exists but cannot be read stops ask before the comment and the question', async () => {
  run = await startedRun('2026-12-07T10:00:00.000Z');
  mkdirSync(archiveOf('qa'), { recursive: true });
  assert.throws(() => relatedDecisions(run.context.root, QUESTION));

  const ask = steps.ask(run.context, ['7012', QUESTION]);
  const rejected = await assert.rejects(ask).then(() => true, () => false);
  if (!rejected) assert.equal((await ask).ok, false);

  assert.deepEqual(run.github.comments, []);
  assert.deepEqual(run.service.state.questions, []);
});

test('TC-decisions-archive-04 the threshold of the archive is the active one, and a Moved line is no part of an entry', async () => {
  run = await startedRun('2026-12-07T10:00:00.000Z');
  archive('lead', `## Moved 2026-12-01\n- earlier\n- ${NINE}\n## Moved 2026-12-02\n- later\n`);

  assert.deepEqual(relatedDecisions(run.context.root, 'alpha bravo charlie unrelated'), [NINE]);
  assert.deepEqual(relatedDecisions(run.context.root, 'alpha bravo unrelated'), []);

  archive('lead', `## Moved 2026-12-01\n- ${NINE}\n`);
  assert.deepEqual(relatedDecisions(run.context.root, 'alpha bravo charlie unrelated'), [NINE]);

  archive('lead', '');
  writeFileSync(fileOf('lead'), `- ${NINE}\n`);
  assert.deepEqual(relatedDecisions(run.context.root, 'alpha bravo charlie unrelated'), [NINE]);
});

test('TC-decisions-archive-06 start lists only the active files and leaves the archives, and the skill text tells about archives', async () => {
  run = await startedRun('2026-12-07T10:00:00.000Z');
  archive('common', '## Moved 2026-12-01\n- one\n');
  archive('lead', '## Moved 2026-12-01\n- two\n');
  const before = ['common', 'lead'].map((role) => readFileSync(archiveOf(role), 'utf8'));

  const started = await steps.start(run.context);

  assert.deepEqual(started.decisions, [fileOf('common'), fileOf('lead')]);
  assert.deepEqual(['common', 'lead'].map((role) => readFileSync(archiveOf(role), 'utf8')), before);

  const skill = readFileSync(SKILL, 'utf8');
  const required = [/decisions\/archive\/<role>\.md/, /not read at start/, /searched by `ask`/, /grep/];
  for (const pattern of required) assert.match(skill, pattern, `SKILL.md misses ${pattern}`);
  for (const gone of [/merge or drop/, /the 41st entry/]) assert.doesNotMatch(skill, gone, `SKILL.md still holds ${gone}`);
});
