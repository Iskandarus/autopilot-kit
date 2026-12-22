import { LEARNED, RULES_FILE, SKILL_FILE, SKILL_TEXT, UI_FILE, report, uxWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const withFiles = (files) => uxWorld({ files: { [UI_FILE]: 'home', ...files } });

const REFUSED = [
  { name: 'SKILL.md is missing', files: { [SKILL_FILE]: null }, named: [SKILL_FILE] },
  { name: 'SKILL.md holds no ID', files: { [SKILL_FILE]: '# UX rules' }, named: [SKILL_FILE] },
  { name: 'SKILL.md holds UX-02 twice', files: { [SKILL_FILE]: `${SKILL_TEXT}\n- UX-02: Again.` }, named: [SKILL_FILE, 'UX-02'] },
  { name: 'a rule of the project has no UX-P', files: { [RULES_FILE]: `${LEARNED}\n\n## UX-08: Keep the sort` }, named: [RULES_FILE, 'UX-08'] },
  { name: 'a rule of the project is there twice', files: { [RULES_FILE]: `${LEARNED}\n\n- UX-P01: Again` }, named: [RULES_FILE, 'UX-P01'] },
];

for (const { name, files, named } of REFUSED) {
  test(`TC-ux-report-gate-07 no report is taken when ${name} at its commit`, async () => {
    world = await withFiles(files);
    const before = world.traces();

    const answer = await world.verdict('pass', report());

    assert.equal(answer.ok, false);
    for (const part of named) assert.ok(answer.reason.includes(part), answer.reason);
    assert.deepEqual(world.traces(), before);
  });
}

test('TC-ux-report-gate-07 a rule the task commits counts, and one that is not committed does not', async () => {
  world = await withFiles({ [RULES_FILE]: `${LEARNED}\n\n## UX-P02\n\nKeep the sort.` });
  appendFileSync(join(world.worktree, RULES_FILE), '\n## UX-P03: Not committed\n');
  appendFileSync(join(world.root, RULES_FILE), '\n## UX-P04: Not committed\n');

  assert.match((await world.verdict('pass', report())).reason, /UX-P02/);
  const answer = await world.verdict('pass', report({ 'UX-P02': 'pass' }));

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.ux.rules, 9);
  assert.equal('noRulesFile' in answer, false);
});

test('TC-ux-report-gate-07 a project with no rules file has no learned rules and the answer names the missing file', async () => {
  world = await withFiles({ [RULES_FILE]: null });

  const answer = await world.verdict('pass', report({ 'UX-P01': null }));

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.noRulesFile, RULES_FILE);
  assert.equal((await world.ready()).ux.rules, 7);
});

test('TC-ux-report-gate-07 test-done names the missing rules file too', async () => {
  world = await uxWorld({ testers: ['desktop'], ux: { paths: ['kit/ui/'], rules: 'docs/ux/mistyped.md' } });
  world.inTest('desktop');

  const answer = await world.done('desktop', 'pass', report({ 'UX-P01': null }));

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.noRulesFile, 'docs/ux/mistyped.md');
});

test('TC-ux-report-gate-07 a rules file with no ID, or with IDs only in fenced code and in prose, holds no learned rule', async () => {
  world = await withFiles({ [RULES_FILE]: '# Learned rules\n\nWrite each as UX-P01: a rule.\n\n```\n## UX-P01: An example\n```' });

  const answer = await world.verdict('pass', report({ 'UX-P01': null }));

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.ux.rules, 7);
  assert.equal('noRulesFile' in answer, false);
});
