process.env.TZ = 'Asia/Tashkent';
import { TEMP } from '../../../support/sandbox.mjs';
import { ISSUE } from '../step/support.mjs';
import { recordOfVersion1 } from '../../plan/support.mjs';
import { LINE, MAY_AGREE, SVC, SVC_FILE, pathsWorld, recordWith } from '../../plan/paths/support.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { parseRecord, recordText } from '../../../../owner/plan/record.mjs';

const SKILLS = 'kit/.claude/skills/';
const ONE = 'kit/svc/one.mjs';
const WHOLE = recordWith(` ${SVC}`, { shown: SVC });

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const shownOf = (record) => record.tasks.map(({ number, securityPaths }) => [number, securityPaths]);

test('the last line of a record names each path shown as a security path once, in the order of the tasks, and gives it to every task that names it', () => {
  const task = (number, ownerPaths, securityPaths) => ({ number, role: 'core', slug: `x-${number}`, hash: 'a'.repeat(64), ownerPaths, securityPaths });
  const record = { version: 1, by: 'chat', at: '2026-12-21 14:30 (09:30 UTC)', plan: 'b'.repeat(64) };

  const body = recordText({ ...record, tasks: [task(502, [SVC, ONE], [SVC, ONE]), task(501, [SKILLS, SVC], [SVC])] });

  assert.equal(body.split('\n').at(-1), 'Security paths: kit/svc/, kit/svc/one.mjs');
  assert.deepEqual(shownOf(parseRecord(body)), [[501, [SVC]], [502, [SVC, ONE]]]);
});

test('a record with no path shown as a security path has no such line and reads as before', () => {
  for (const body of [recordOfVersion1(), recordWith(` ${LINE}`), recordWith(` ${SVC}`)]) {
    const record = parseRecord(body);

    assert.equal(recordText(record), body);
    assert.deepEqual(shownOf(record), [[501, undefined], [502, undefined]]);
  }
});

const lines = WHOLE.split('\n');
const shown = (words, ending = ` ${SVC}`) => recordWith(ending, { shown: words });

const DOUBTFUL = {
  'names no path': shown(''),
  'names a path no task names': shown('kit/other/'),
  'names a wider folder': shown('kit/'),
  'names a path beside one no task names': shown(`${SVC}, kit/other/`),
  'names a path twice': shown(`${SVC}, ${SVC}`),
  'names the paths in another order': shown(`${ONE}, ${SVC}`, ` ${SVC}, ${ONE}`),
  'joins the paths by a comma alone': shown(`${SVC},${ONE}`, ` ${SVC}, ${ONE}`),
  'ends with a space': shown(`${SVC} `),
  'has two spaces before the path': shown(` ${SVC}`),
  'names the path in another letter case': shown('KIT/svc/'),
  'is in another letter case': WHOLE.replace('Security paths:', 'Security Paths:'),
  'stands twice': `${WHOLE}\n${lines.at(-1)}`,
  'stands before the tasks': [...lines.slice(0, 4), lines.at(-1), ...lines.slice(4, -1)].join('\n'),
  'is followed by another line': `${WHOLE}\nAgreed.`,
  'stands with no task': [...lines.slice(0, 4), lines.at(-1)].join('\n'),
};

test('a record whose line of security paths is not exactly the one the kit writes is no record', () => {
  assert.notEqual(parseRecord(WHOLE), null);
  for (const [name, body] of Object.entries(DOUBTFUL)) assert.equal(parseRecord(body), null, name);
});

const NEWER = {
  'an edited record': [recordWith(` ${SVC}`, { version: 2, shown: SVC }), { editedAt: '2026-12-21T10:00:01Z' }],
  'a record of another account': [recordWith(` ${SVC}`, { version: 2, shown: SVC }), { author: 'someone-else', association: 'COLLABORATOR' }],
  'a malformed line': [recordWith(` ${SVC}`, { version: 2, shown: `${SVC}, kit/other/` })],
};

for (const [name, newer] of Object.entries(NEWER)) {
  test(`${name} that names a security path lifts nothing, and the version before it counts`, async () => {
    world = await pathsWorld({ agreed: false, setting: MAY_AGREE, line: SVC, files: { [SVC_FILE]: 'a' } });
    world.say(recordWith(` ${SVC}`));
    world.say(...newer);

    assert.deepEqual(await world.plan('--task', ISSUE), { ok: true, inPlan: true, plan: 500, version: 1, by: 'chat', ownerPaths: [SVC] });
    assert.equal((await world.merge()).code, 'ownerPath');
    assert.deepEqual(world.puts(), []);
  });
}

test('plan --task names the paths shown as security paths, and comment refuses the text of such a record', async () => {
  world = await pathsWorld({ setting: MAY_AGREE, line: `${SKILLS}, ${SVC}` });
  const [record] = world.records();
  assert.equal(record, recordWith(` ${SKILLS}, ${SVC}`, { shown: SVC }));
  assert.deepEqual(await world.plan('--task', ISSUE), { ok: true, inPlan: true, plan: 500, version: 1, by: 'chat', ownerPaths: [SKILLS, SVC], securityPaths: [SVC] });
  const folder = mkdtempSync(join(TEMP, 'security-record-'));
  try {
    const file = join(folder, 'body.md');
    writeFileSync(file, `${record}\n`);

    const answer = await world.call('comment', 500, '--body-file', file);

    assert.equal(answer.ok, false);
    assert.ok(answer.reason.includes('plan agreement record'), answer.reason);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  assert.deepEqual(world.records(), [record]);
});
