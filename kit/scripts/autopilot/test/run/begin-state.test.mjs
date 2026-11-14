import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { runFolder } from '../../run/journal.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 293;
const BRANCH = 'ops/demo-task';
const OPEN_ITEMS = '## Open items\n\n- [ ] Worktrees not removed: flutter-a\n  (Filename too long)\n';
const SESSIONS = '## Previous session\n\n- 290: ready posted\n\n## This session\n\n- begin 293 next\n';

let service;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Demo', status: 'todo' }] });
  fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, board: { [ISSUE]: 'Todo' } });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
});

afterEach(() => service.close());

async function journalWith(state) {
  const { journal } = await steps.start(context);
  const head = readFileSync(journal, 'utf8').split('## Open items')[0];
  writeFileSync(journal, `${head}${OPEN_ITEMS}\n## State\n\n${state}\n${SESSIONS}`);
  return journal;
}

test('TC-journal-no-own-call-01 begin adds the task block with its branch and worktree lines to State', async () => {
  const journal = await journalWith('- checks: node --test\n');
  const before = readFileSync(journal, 'utf8');

  const result = await steps.begin(context, [String(ISSUE), BRANCH]);

  assert.equal(result.ok, true);
  const expected = before.replace('- checks: node --test\n\n## Previous session', `- checks: node --test\n\n### ${ISSUE}\n\n- branch: ${BRANCH}\n- worktree: ${result.path}\n\n## Previous session`);
  assert.equal(readFileSync(journal, 'utf8'), expected);
});

test('TC-journal-no-own-call-01 begin with no open journal writes no journal', async () => {
  const result = await steps.begin(context, [String(ISSUE), BRANCH]);

  assert.equal(result.ok, true);
  assert.equal(existsSync(runFolder(context.root)), false);
});

for (const [example, worktreeLine] of [['without a worktree line', ''], ['with a worktree line', '- worktree: D:/old/path\n']]) {
  test(`TC-journal-no-own-call-02 begin sets the two lines of an existing block in place and leaves every other byte: ${example}`, async () => {
    const block = `### ${ISSUE} Demo\n\n- branch: old/name\n${worktreeLine}- rounds: 1 (review)\n- agent: a1 | ops | sonnet | 2026-10-27T08:00:00Z | 40000 | ended\n\n### 294 Other\n\n- branch: ops/other\n`;
    const journal = await journalWith(block);
    const before = readFileSync(journal, 'utf8');

    const result = await steps.begin(context, [String(ISSUE), BRANCH]);

    const set = worktreeLine === ''
      ? `### ${ISSUE} Demo\n\n- branch: ${BRANCH}\n- rounds: 1 (review)\n- agent: a1 | ops | sonnet | 2026-10-27T08:00:00Z | 40000 | ended\n- worktree: ${result.path}\n\n### 294`
      : `### ${ISSUE} Demo\n\n- branch: ${BRANCH}\n- worktree: ${result.path}\n- rounds: 1 (review)\n- agent: a1 | ops | sonnet | 2026-10-27T08:00:00Z | 40000 | ended\n\n### 294`;
    assert.equal(readFileSync(journal, 'utf8'), before.replace(/### 293 Demo[\s\S]*?### 294/, set));
  });
}

for (const issue of ['45x', '', 'abc']) {
  test(`TC-journal-no-own-call-06 begin refuses an issue that is not a number and writes no journal: "${issue}"`, async () => {
    const journal = await journalWith('- checks: node --test\n');
    const before = readFileSync(journal, 'utf8');

    const result = await steps.begin(context, [issue, BRANCH]);

    assert.equal(result.ok, false);
    assert.match(result.reason, /number/);
    assert.equal(readFileSync(journal, 'utf8'), before);
  });
}
