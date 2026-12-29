import { BODY, LINK, otherReads, patches, world, writes } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';

const LINE = `Blocked by: ${LINK}`;

const BODIES = [
  { name: 'with the section', body: BODY, written: BODY.replace(' none.\n', ` none.\n${LINE}\n`) },
  { name: 'with a section after it', body: '## Dependencies\n\n none.\n\n## Done when\n\n- [ ] a\n', written: `## Dependencies\n\n none.\n${LINE}\n\n## Done when\n\n- [ ] a\n` },
  { name: 'without the section', body: '## Done when\n\n- [ ] a\n', written: `## Done when\n\n- [ ] a\n\n## Dependencies\n\n${LINE}\n` },
  { name: 'without a last line end', body: '## Dependencies\n\n none.', written: `## Dependencies\n\n none.\n${LINE}` },
  { name: 'with CRLF ends', body: BODY.replaceAll('\n', '\r\n'), written: BODY.replace(' none.\n', ` none.\n${LINE}\n`).replaceAll('\n', '\r\n') },
];

for (const { name, body, written } of BODIES) {
  test(`TC-outside-waits-record-01 depend records an issue of another repository once in a body ${name}`, async () => {
    const { github, journal, context } = world({ body });

    const first = await steps.depend(context, ['7501', LINK]);
    const second = await steps.depend(context, ['7501', LINK]);

    assert.deepEqual(first, { ok: true, issue: 7501, blockedBy: LINK, state: 'open', already: false });
    assert.deepEqual(second, { ok: true, issue: 7501, blockedBy: LINK, state: 'open', already: true });
    assert.equal(github.issues[7501].body, written);
    assert.equal(patches(github).length, 1);
    assert.equal(writes(github).length, 1);
    assert.equal(otherReads(github).length, 2);
    assert.ok(!journal.some((entry) => entry.startsWith('dependency')));
  });
}

for (const suffix of ['/', '?x=1', '#issuecomment-1']) {
  test(`TC-outside-waits-record-01 depend drops ${suffix} after the number of the address`, async () => {
    const { github, context } = world();

    const result = await steps.depend(context, ['7501', `${LINK}${suffix}`]);

    assert.deepEqual(result, { ok: true, issue: 7501, blockedBy: LINK, state: 'open', already: false });
    assert.ok(github.issues[7501].body.includes(` none.\n${LINE}\n`));
  });
}

test('TC-outside-waits-record-03 an address of this repository in any letter case sets the GitHub dependency and writes no body', async () => {
  const { github, journal, context } = world();

  const byAddress = await steps.depend(context, ['7501', 'https://github.com/Owner/Repo/issues/7500']);
  const byNumber = await steps.depend(context, ['7501', '7500']);

  assert.deepEqual(byAddress, { ok: true, issue: 7501, blockedBy: 7500, already: false });
  assert.deepEqual(byNumber, { ...byAddress, already: true });
  assert.deepEqual(journal, ['dependency 7501 blocked by 7500']);
  assert.equal(patches(github).length, 0);
  assert.equal(github.issues[7501].body, BODY);
});

test('TC-outside-waits-record-03 an issue named by its own address is refused and nothing is written', async () => {
  const { github, journal, context } = world();

  const result = await steps.depend(context, ['7501', 'https://github.com/owner/repo/issues/7501']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /cannot wait for itself/);
  assert.deepEqual(journal, []);
  assert.deepEqual(github.commands, []);
});

const RECORDED = [
  { fields: { state: 'closed', reason: 'completed' }, state: 'done' },
  { fields: { state: 'closed', reason: 'not_planned' }, state: 'cancelled' },
  { fields: { state: 'closed', reason: 'duplicate' }, state: 'cancelled' },
  { fields: { state: 'closed' }, state: 'unknown' },
];

for (const { fields, state } of RECORDED) {
  test(`depend records a wait for an issue closed as ${fields.reason ?? 'no reason'} and answers ${state}`, async () => {
    const { github, context } = world();
    github.elsewhere['other-owner/other-repo#593'] = fields;

    const result = await steps.depend(context, ['7501', LINK]);

    assert.equal(result.state, state);
    assert.ok(github.issues[7501].body.includes(LINE));
  });
}

test('depend refuses a line that would stand in a fenced block that is not closed', async () => {
  const { github, context } = world({ body: '## Dependencies\n\n```\nlog\n' });

  const result = await steps.depend(context, ['7501', LINK]);

  assert.equal(result.ok, false);
  assert.match(result.reason, /fenced block/);
  assert.equal(writes(github).length, 0);
});
