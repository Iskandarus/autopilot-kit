process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { validConfig } from '../../config/load.mjs';
import { RECOMMENDED_RU } from '../../service/texts.mjs';
import { steps } from '../../skill.mjs';
import { startedRun } from '../journal/support.mjs';

const KIT_CONFIG = JSON.parse(readFileSync(new URL('../../../../autopilot.config.json', import.meta.url), 'utf8'));
const TESTER_CONFIG = validConfig({ ...KIT_CONFIG, agents: { ...KIT_CONFIG.agents, tester: 'Tests the app' }, testers: { desktop: { agent: 'tester', description: 'Tests on Windows' } } });

let run;

afterEach(async () => {
  useConfig(null);
  await run.close();
});

const folder = () => join(run.folder, 'decisions');
const fileOf = (role) => join(folder(), `${role}.md`);
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const shas = () => Object.fromEntries(readdirSync(folder()).filter((name) => name.endsWith('.md')).map((name) => [name, sha(join(folder(), name))]));

test('TC-promote-decisions-01 promotions lists every entry of the active files with a target from its file, never an archived one, and changes nothing', async () => {
  run = await startedRun('2026-12-10T10:00:00.000Z');
  useConfig(TESTER_CONFIG);
  const long = `${'w'.repeat(100)}tail`;
  writeFileSync(fileOf('common'), `- first rule\n- ${long}\n`);
  writeFileSync(fileOf('qa'), '- Type the sign-in code on the emulator\n');
  mkdirSync(join(folder(), 'archive'), { recursive: true });
  writeFileSync(join(folder(), 'archive', 'qa.md'), '## Moved 2026-12-01\n- archived one\n');
  const before = shas();

  const result = await steps.promotions(run.context);

  assert.equal(result.ok, true);
  assert.deepEqual(result.candidates, [
    { role: 'common', name: 'first rule', entry: '- first rule', target: 'CLAUDE.md' },
    { role: 'common', name: 'w'.repeat(100), entry: `- ${long}`, target: 'CLAUDE.md' },
    { role: 'qa', name: 'Type the sign-in code on the emulator', entry: '- Type the sign-in code on the emulator', target: '.claude/agents/tester.md' },
  ]);
  assert.deepEqual(shas(), before);
});

test('TC-promote-decisions-01 a file of a role proposes the role agent, and lead goes to CLAUDE.md', async () => {
  run = await startedRun('2026-12-10T10:00:00.000Z');
  writeFileSync(fileOf('lead'), '- lead rule\n');
  writeFileSync(fileOf('design'), '- design rule\n');

  const result = await steps.promotions(run.context);

  assert.deepEqual(result.candidates.map(({ role, target }) => [role, target]), [['design', '.claude/agents/design.md'], ['lead', 'CLAUDE.md']]);
});

test('TC-promote-decisions-02 promotions answers an empty list for empty files and for no decisions folder, and creates nothing', async () => {
  run = await startedRun('2026-12-10T10:00:00.000Z');

  assert.deepEqual(await steps.promotions(run.context), { ok: true, candidates: [] });

  rmSync(folder(), { recursive: true });

  assert.deepEqual(await steps.promotions(run.context), { ok: true, candidates: [] });
  assert.equal(existsSync(folder()), false);
});

test('TC-promote-decisions-02 promotions lists an entry with an indented continuation line whole', async () => {
  run = await startedRun('2026-12-10T10:00:00.000Z');
  writeFileSync(fileOf('common'), '- first line\n  second line\n- next\n');

  const { candidates } = await steps.promotions(run.context);

  assert.deepEqual(candidates.map(({ name, entry }) => [name, entry]), [['first line', '- first line\n  second line'], ['next', '- next']]);
});

test('TC-promote-decisions-03 ask with the listed candidates and --decisions-read posts one Russian question and moves the card to Waiting for owner', async () => {
  run = await startedRun('2026-12-10T10:00:00.000Z');
  run.github.issues[7100] = { state: 'OPEN', labels: [] };
  run.github.board.set(7100, 'In progress');
  run.service.state.rows?.push({ issue: 7100, title: 'Promote standing decisions', status: 'progress' });
  const entry = 'Type the sign-in code on the emulator, never send it to the bot';
  writeFileSync(fileOf('qa'), `- ${entry}\n`);
  const { candidates } = await steps.promotions(run.context);
  const question = `Move these decisions into rules? 1. ${candidates[0].name}`;
  const ru = ['--ru-question', '\u041f\u0435\u0440\u0435\u043d\u0435\u0441\u0442\u0438 \u0440\u0435\u0448\u0435\u043d\u0438\u044f?', '--ru-option', `\u041f\u0435\u0440\u0435\u043d\u0435\u0441\u0442\u0438 \u0432\u0441\u0451 ${RECOMMENDED_RU}`, '--ru-option', '\u041e\u0441\u0442\u0430\u0432\u0438\u0442\u044c \u0432\u0441\u0451', '--ru-option', '\u0412\u044b\u0431\u0440\u0430\u0442\u044c \u0432 \u0447\u0430\u0442\u0435'];
  const args = ['7100', question, 'Move all proposed (recommended)', 'Keep all', 'Choose per entry in the chat', ...ru, '--decisions-read'];

  const result = await steps.ask(run.context, args);

  assert.deepEqual(result, { ok: true });
  assert.equal(run.service.state.questions.length, 1);
  assert.equal(run.service.state.questions[0].question, ru[1]);
  assert.deepEqual(run.service.state.questions[0].options.map((option) => option.text), ['Move all proposed (recommended)', 'Keep all', 'Choose per entry in the chat']);
  assert.equal(run.github.board.get(7100), 'Waiting for owner');
});
