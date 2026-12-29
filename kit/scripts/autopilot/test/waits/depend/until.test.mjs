import { BODY, patches, world, writes } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';

process.env.TZ = 'Asia/Tokyo';

const NOW = Date.parse('2026-12-30T09:00:00Z');

function atNine(fields) {
  const set = world(fields);
  set.context.clock = { now: () => NOW };
  return set;
}

const utc = (date) => date.toISOString().replace('.000Z', 'Z');

test('TC-outside-waits-record-02 depend --until writes one line with the UTC form of the local moment, and a later call replaces it', async () => {
  const { github, context } = atNine();
  const nine = utc(new Date(2026, 11, 31, 9, 0));
  assert.equal(nine, '2026-12-31T00:00:00Z');

  const first = await steps.depend(context, ['7501', '--until', '2026-12-31 09:00']);
  const written = github.issues[7501].body;
  const second = await steps.depend(context, ['7501', '--until', '2027-01-02T07:00:00Z']);
  const third = await steps.depend(context, ['7501', '--until', '2027-01-02T08:00:00+01:00']);

  assert.deepEqual(first, { ok: true, issue: 7501, until: nine, local: '2026-12-31 09:00', already: false });
  assert.equal(written, BODY.replace(' none.\n', ` none.\nBlocked until: ${nine}\n`));
  assert.equal(second.until, '2027-01-02T07:00:00Z');
  assert.equal(second.already, false);
  assert.equal(third.already, true);
  assert.equal(github.issues[7501].body, BODY.replace(' none.\n', ' none.\nBlocked until: 2027-01-02T07:00:00Z\n'));
  assert.equal(patches(github).length, 2);
});

test('TC-outside-waits-record-02 a bare date is 00:00 local time', async () => {
  const { context } = atNine();

  const result = await steps.depend(context, ['7501', '--until', '2027-01-05']);

  assert.equal(result.until, utc(new Date(2027, 0, 5)));
  assert.equal(result.local, '2027-01-05 00:00');
});

test('TC-outside-waits-record-02 several lines become one, keeping the list mark and the CRLF ends', async () => {
  const body = '## Dependencies\r\n\r\n- Blocked until: 2027-01-01T00:00:00Z\r\nBlocked until: 2027-02-01T00:00:00Z\r\n\r\nafter\r\nBlocked until: soon';
  const { github, context } = atNine({ body });

  await steps.depend(context, ['7501', '--until', '2027-01-02T07:00:00Z']);

  assert.equal(github.issues[7501].body, '## Dependencies\r\n\r\n- Blocked until: 2027-01-02T07:00:00Z\r\n\r\nafter\r\n');
});

for (const value of ['2026-12-30T08:59:00Z', '2026-12-30T09:00:00Z', '2026-02-30', '2027-13-01', 'tomorrow', '']) {
  test(`TC-outside-waits-record-02 depend --until "${value}" is refused and nothing is written`, async () => {
    const { github, context } = atNine();

    const result = await steps.depend(context, ['7501', '--until', value]);

    assert.equal(result.ok, false);
    assert.ok(result.reason);
    assert.equal(writes(github).length, 0);
    assert.equal(github.issues[7501].body, BODY);
  });
}

test('depend --until does not change a line that stands inside Done when', async () => {
  const body = '## Done when\n\nBlocked until: 2027-01-01T00:00:00Z\n';
  const { github, context } = atNine({ body });

  const result = await steps.depend(context, ['7501', '--until', '2027-01-02T07:00:00Z']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /Done when/);
  assert.equal(writes(github).length, 0);
});

for (const args of [['7501', '--until'], ['7501', '--until', '2027-01-02', 'x'], ['x', '--until', '2027-01-02']]) {
  test(`depend ${args.join(' ')} is refused and calls nothing`, async () => {
    const { github, context } = atNine();

    const result = await steps.depend(context, args);

    assert.equal(result.ok, false);
    assert.match(result.reason, /depend <issue>/);
    assert.deepEqual(github.commands, []);
  });
}
