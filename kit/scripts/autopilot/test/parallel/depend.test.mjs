import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const posts = (github) => github.commands.filter((line) => line.startsWith('gh api --method POST'));

test('depend sets a GitHub issue dependency through gh, and a second call finds it set and posts nothing', async () => {
  const journal = [];
  const github = fakeGitHub({ journal, blockers: { 7501: [[7400, 'closed']] } });
  const context = mainFolder();

  const first = await steps.depend(context, ['7501', '7500']);
  const second = await steps.depend(context, ['7501', '7500']);

  assert.deepEqual(first, { ok: true, issue: 7501, blockedBy: 7500, already: false });
  assert.deepEqual(second, { ok: true, issue: 7501, blockedBy: 7500, already: true });
  assert.deepEqual(journal, ['dependency 7501 blocked by 7500']);
  assert.deepEqual(posts(github), ['gh api --method POST repos/{owner}/{repo}/issues/7501/dependencies/blocked_by -F issue_id=907500']);
});

for (const args of [[], ['7501'], ['7501', '7501'], ['7501', 'x'], ['-7501', '7500']]) {
  test(`depend ${args.join(' ') || 'with no issues'} is refused and calls nothing`, async () => {
    const github = fakeGitHub();

    const result = await steps.depend(mainFolder(), args);

    assert.equal(result.ok, false);
    assert.match(result.reason, /depend <issue> <blocking issue>/);
    assert.deepEqual(github.commands, []);
  });
}
