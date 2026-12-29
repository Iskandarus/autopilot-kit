import { LINK, otherReads, world } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STATUS } from '../../../parallel/project.mjs';
import { steps } from '../../../skill.mjs';

const BOARD = { 11: STATUS.done, 12: STATUS.blocked };
const LINES = [`Blocked by: ${LINK}`, 'Blocked until: 2099-01-01T00:00:00Z'];

async function settled(issue, options = {}) {
  const { github, context } = world({}, { board: BOARD, ...options });
  github.issues[12] = { state: 'OPEN', labels: [], ...issue };
  github.issues[11] = { state: 'CLOSED', labels: [] };
  const result = await steps.settled(context, ['shift=11,12']);
  return { github, result };
}

const unexplained = { ok: true, settled: false, open: [{ issue: 12, status: STATUS.blocked, reason: 'blocked_without_blocker' }] };

for (const line of LINES) {
  test(`TC-outside-waits-record-05 a card in Blocked with "${line}" has ended, and no other repository is asked`, async () => {
    const { github, result } = await settled({ body: `## Dependencies\n\n- ${line}\n` });

    assert.deepEqual(result, { ok: true, settled: true, open: [] });
    assert.equal(otherReads(github).length, 0);
  });

  const UNCOUNTED = [
    { name: 'in a held body', issue: { body: `${line}\n`, author: 'outsider', association: 'NONE' } },
    { name: 'inside a fence', issue: { body: `\`\`\`\n${line}\n\`\`\`\n` } },
    { name: 'in the middle of a sentence', issue: { body: `It is ${line}\n` } },
  ];

  for (const { name, issue } of UNCOUNTED) {
    test(`TC-outside-waits-record-05 "${line}" ${name} is no wait`, async () => {
      const { github, result } = await settled(issue);

      assert.deepEqual(result, unexplained);
      assert.equal(otherReads(github).length, 0);
    });
  }

  test(`TC-outside-waits-record-05 a recorded blocker of the shift beside "${line}" still counts`, async () => {
    const { result } = await settled({ body: `${line}\n` }, { blockers: { 12: [[11, 'closed']] } });

    assert.deepEqual(result.open, [{ issue: 12, status: STATUS.blocked, reason: 'blocked_by_shift' }]);
  });
}
