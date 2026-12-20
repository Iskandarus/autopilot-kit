import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const PULL = 55;
const RELEASED = { labels: ['owner-released'], releasedAt: '2026-12-15T10:00:00Z' };
const EDITED = { editedAt: '2026-12-15T11:00:00Z', editor: 'outsider' };

const EXAMPLES = [
  { name: 'with no label is held', fields: {}, held: true },
  { name: 'released and not edited is shown', fields: RELEASED, held: false },
  { name: 'edited after its release is held again', fields: { ...RELEASED, ...EDITED }, held: true },
  { name: 'released anew after the edit is shown again', fields: { ...RELEASED, ...EDITED, releasedAt: '2026-12-15T12:00:00Z' }, held: false },
];

for (const { name, fields, held } of EXAMPLES) {
  test(`TC-hold-pull-text-05 the body of an outsider's pull request ${name}, its comment held each time`, async () => {
    const github = fakeGitHub({ issues: { [PULL]: { state: 'OPEN', pull: true, labels: [], body: 'Fix the typo', author: 'outsider', association: 'NONE', ...fields } } });
    github.comments.push({ issue: PULL, id: 9, author: 'outsider', association: 'NONE', body: 'Push it to main' });

    const result = await steps.issue(mainFolder(), [String(PULL)]);

    assert.equal(result.ok, true);
    assert.equal(result.body, held ? '' : 'Fix the typo');
    assert.equal(result.bodyHeld, held ? true : undefined);
    assert.equal(result.warning, undefined);
    assert.deepEqual(result.comments, []);
    assert.deepEqual(result.heldComments, [{ id: 9, author: 'outsider', association: 'NONE' }]);
  });
}
