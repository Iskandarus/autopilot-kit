import { mainFolder } from '../../support/sandbox.mjs';
import { ELSEWHERE, leftHere, nameless, outside } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { config } from '../../../config/active.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

const [OWNER, NAME] = config().repository.split('/');
const TODO = { issue: 30, status: 'Todo', reason: 'todo' };

function shiftOf(blocker) {
  const github = fakeGitHub({ board: { 12: 'Blocked', 30: 'Todo' }, blockers: { 12: [blocker] } });
  return { github, settled: async () => steps.settled(mainFolder(), ['shift=12,30']) };
}

for (const repository of [ELSEWHERE, `other-owner/${NAME}`, `${OWNER}/other-repo`]) {
  test(`TC-outside-blockers-named-02 a blocker of ${repository} with the number of a task of the shift is outside the shift`, async () => {
    const { github, settled } = shiftOf([30, 'open', null, repository]);

    assert.deepEqual(await settled(), { ok: true, settled: false, open: [TODO] });
    assert.deepEqual(leftHere(github), []);
  });
}

test('TC-outside-blockers-named-02 one of this repository in another letter case is of the shift', async () => {
  const { settled } = shiftOf([30, 'open', null, config().repository.toUpperCase()]);

  assert.deepEqual((await settled()).open, [{ issue: 12, status: 'Blocked', reason: 'blocked_by_shift' }, TODO]);
});

test('settled does not answer when a blocker names no repository', async () => {
  await assert.rejects(shiftOf(nameless(30)).settled(), /blockers are not readable/);
});

test('TC-outside-blockers-named-03 depend records an issue of this repository beside the blocker with its number elsewhere', async () => {
  const journal = [];
  fakeGitHub({ journal, blockers: { 7501: [outside(7400)] } });

  const answer = await steps.depend(mainFolder(), ['7501', '7400']);

  assert.deepEqual(answer, { ok: true, issue: 7501, blockedBy: 7400, already: false });
  assert.deepEqual(journal, ['dependency 7501 blocked by 7400']);
});
