import { LEARNED, PR, RULES_FILE, SKILL_FILE, SKILL_TEXT, UI_FILE, report, uxWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { commitAll, gitIn } from '../../owner/merge/step/support.mjs';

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
  world = await uxWorld({ mainFiles: { [RULES_FILE]: null } });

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
  world = await uxWorld({ mainFiles: { [RULES_FILE]: '# Learned rules\n\nWrite each as UX-P01: a rule.\nUX-01 holds beside them.\n\n- See UX-02 and the skill ux-rules.\n- ux-rules is that skill.\n\n```\n## UX-P01: An example\n- **UX-P02**: Another\n```' } });

  const answer = await world.verdict('pass', report({ 'UX-P01': null }));

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.ux.rules, 7);
  assert.equal('noRulesFile' in answer, false);
});

for (const line of ['- ux-P02: Keep the sort', '## Ux-p02: Keep the sort', '- uX-P02: Keep the sort']) {
  test(`TC-ux-process-01 a learned rule written as "${line}" is refused by file and line and nothing is recorded`, async () => {
    world = await withFiles({ [RULES_FILE]: `${LEARNED}\n\n${line}` });
    const before = world.traces();

    const answer = await world.verdict('pass', report());

    assert.equal(answer.ok, false, 'the rule was dropped');
    for (const part of [RULES_FILE, 'line 5', line, '## UX-P<name>: <text>']) assert.ok(answer.reason.includes(part), answer.reason);
    assert.deepEqual(world.traces(), before);
  });
}

test('TC-ux-process-02 a line that only mentions a mixed-case ID or the name ux-rules is not refused', async () => {
  const mentions = '- See ux-P02 for the sort.\n\nUx-P02: Keep the sort\n\n- Ux-rules is that skill.\n\n```\n## Ux-p02: An example\n```';
  world = await withFiles({ [RULES_FILE]: `${LEARNED}\n\n${mentions}` });

  const answer = await world.verdict('pass', report());

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.ux.rules, 8);
});

const OTHER_FORMS = [
  ['no colon', '## UX-P02 Keep the sort'],
  ['bold', '- **UX-P02**: Keep the sort'],
  ['bold with its text', '- **UX-P02: Keep the sort**'],
  ['a checkbox', '- [ ] UX-P02: Keep the sort'],
  ['a ticked checkbox', '1. [x] UX-P02: Keep the sort'],
  ['code', '### `UX-P02`: Keep the sort'],
  ['a link', '* [UX-P02](sort.md)'],
  ['a tag', '- <b>UX-P02</b>: Keep the sort'],
  ['a quote', '> - UX-P02: Keep the sort'],
  ['lower case', '- ux-p02: Keep the sort'],
  ['mixed case', '- ux-P02: Keep the sort'],
  ['an underlined heading', 'UX-P02: Keep the sort\n---------------------'],
];

for (const [name, line] of OTHER_FORMS) {
  test(`a learned rule written with ${name} is refused by file and line and not dropped`, async () => {
    world = await withFiles({ [RULES_FILE]: `${LEARNED}\n\n${line}` });
    const before = world.traces();

    const answer = await world.verdict('pass', report());

    assert.equal(answer.ok, false, 'the rule was dropped');
    for (const part of [RULES_FILE, 'line 5', line.split('\n')[0]]) assert.ok(answer.reason.includes(part), answer.reason);
    assert.deepEqual(world.traces(), before);
  });
}

test('a rule of SKILL.md written in another form is refused by file and line', async () => {
  world = await withFiles({ [SKILL_FILE]: `- **UX-08**: Keep the sort.\n${SKILL_TEXT}` });

  const { ok, reason } = await world.verdict('pass', report());

  assert.equal(ok, false, 'the rule was dropped');
  for (const part of [SKILL_FILE, 'line 1', 'UX-08']) assert.ok(reason.includes(part), reason);
});

const REMOVED = [
  { name: 'the file of the learned rules', files: { [RULES_FILE]: null }, id: 'UX-P01' },
  { name: 'one learned rule', files: { [RULES_FILE]: '# Learned rules' }, id: 'UX-P01' },
  { name: 'one rule of SKILL.md', files: { [SKILL_FILE]: SKILL_TEXT.replace(/^- UX-06.*\n/m, '') }, id: 'UX-06' },
];

for (const { name, files, id } of REMOVED) {
  test(`a branch that removes ${name} is still judged by the rules on main`, async () => {
    world = await withFiles(files);

    const without = await world.verdict('pass', report({ [id]: null }));
    assert.equal(without.ok, false, 'the rule was not asked for');
    assert.ok(without.reason.includes(id), without.reason);

    const complete = await world.verdict('pass', report());
    assert.equal(complete.ok, true, complete.reason);
    assert.equal(complete.ux.rules, 8);
  });
}

function learnOnMain() {
  commitAll(world.root, { [RULES_FILE]: `${LEARNED}\n\n## UX-P02: Keep the sort` }, 'Learn a rule');
  gitIn(world.root, 'push', '-q', 'origin', 'main');
  gitIn(world.root, 'fetch', '-q', 'origin');
}

test('a rule learned on main after the branch was made is asked of its report', async () => {
  world = await uxWorld();
  learnOnMain();

  const without = await world.verdict('pass', report());
  assert.equal(without.ok, false, 'the rule was not asked for');
  assert.match(without.reason, /UX-P02 has no line/);

  assert.equal((await world.verdict('pass', report({ 'UX-P02': 'pass' }))).ok, true);
});

test('a report given before a rule was learned on main counts after a plain rebase', async () => {
  world = await uxWorld();
  await world.verdict('pass', report());
  learnOnMain();
  gitIn(world.worktree, 'rebase', '-q', 'origin/main');
  gitIn(world.worktree, 'push', '-q', '--force-with-lease', 'origin', 'core/x-one');
  world.github.pulls[PR].head = gitIn(world.worktree, 'rev-parse', 'HEAD');

  const answer = await world.ready();

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.ux.rules, 8);
});

test('a fault of the rules on main that the branch mends does not stop its report', async () => {
  world = await uxWorld({ mainFiles: { [RULES_FILE]: `${LEARNED}\n\n## UX-P01: Again\n\n## UX-08: Keep the sort` }, files: { [UI_FILE]: 'home', [RULES_FILE]: LEARNED } });

  const answer = await world.verdict('pass', report());

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.ux.rules, 8);
});
