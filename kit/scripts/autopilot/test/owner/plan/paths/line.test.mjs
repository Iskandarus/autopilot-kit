import { ISSUE } from '../../merge/step/support.mjs';
import { russianFor } from '../chat/support.mjs';
import { PARENT } from '../support.mjs';
import { HASHES, SECURITY, body501, pathsWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { FLOOR } from '../../../../owner/merge/paths.mjs';

const malformed = (entry) => `Issue 501 has an Owner paths line with an entry that is not a path or a folder/ in the plain form of git: "${entry}"`;
const ownerOnly = (entry, group, listed) => `Issue 501 names the owner path ${entry}, which is or holds a path only the owner merges (${group}: ${listed}): take it out of its Owner paths line`;
const uncovered = (entry) => `Issue 501 names the owner path ${entry}, which no entry of autoMerge.ownerPaths on origin/main covers: name an entry of that list or a path inside one`;

async function assertNeitherWay(world, reason) {
  const given = russianFor({ ...HASHES, ownerPaths: { [ISSUE]: ['kit/.claude/skills/'] } });
  for (const way of ['--propose', '--agreed-in-chat']) assert.deepEqual(await world.withFile(way, given), { ok: false, reason }, way);
  assert.deepEqual(world.sent(), []);
  assert.deepEqual(world.records(), []);
}

const LINES = [
  ['kit/**', malformed('kit/**')],
  ['./', malformed('./')],
  ['./kit/.claude/', malformed('./kit/.claude/')],
  ['kit/.claude/../svc/', malformed('kit/.claude/../svc/')],
  ['kit/.claude/,,autopilot-kit.json', malformed('')],
  ['', malformed('')],
  ['/kit/.claude/', malformed('/kit/.claude/')],
  ['kit\\.claude\\', malformed('kit\\.claude\\')],
  ['kit/.claude/sk\u200bills/', malformed('kit/.claude/sk\u200bills/')],
  ['kit/.claude/sk\u202eills/', malformed('kit/.claude/sk\u202eills/')],
  ['kit/.claude/`a`.md', malformed('kit/.claude/`a`.md')],
  ['kit/.claude/a"b.md', malformed('kit/.claude/a"b.md')],
  ['CLAUDE.md', ownerOnly('CLAUDE.md', FLOOR, 'CLAUDE.md')],
  ['.CLAUDE/', ownerOnly('.CLAUDE/', FLOOR, '.claude/')],
  ['kit/SVC/a.mjs', ownerOnly('kit/SVC/a.mjs', SECURITY, 'kit/svc/')],
  ['kit/docs/, .githooks/', ownerOnly('.githooks/', FLOOR, '.githooks/')],
  ['kit/docs/', uncovered('kit/docs/')],
  ['kit/.claude', uncovered('kit/.claude')],
  ['autopilot-kit.json/', uncovered('autopilot-kit.json/')],
  ['kit/.claude/skills/, kit/docs/x.md', uncovered('kit/docs/x.md')],
];

let shared;
let world = null;

before(async () => {
  shared = await pathsWorld({ agreed: false });
});

after(() => shared.close());

for (const [line, reason] of LINES) {
  test(`TC-agreed-owner-paths-04 the line ${JSON.stringify(line)} is refused both ways with its reason and nothing goes out`, async () => {
    shared.setBody(ISSUE, body501(line));

    await assertNeitherWay(shared, reason);
  });
}

test('TC-agreed-owner-paths-04 two lines are refused both ways, also when both name the same path', async () => {
  shared.setBody(ISSUE, `${body501('kit/.claude/skills/')}\nOwner paths: kit/.claude/skills/\n`);

  await assertNeitherWay(shared, 'Issue 501 has more than one Owner paths line');
});

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-agreed-owner-paths-04 kit/ is refused while autoMerge.ownerPaths holds it, as it holds a security path', async () => {
  world = await pathsWorld({ agreed: false, line: 'kit/', listed: ['kit/'] });

  await assertNeitherWay(world, ownerOnly('kit/', SECURITY, 'kit/svc/'));
});

test('TC-agreed-owner-paths-04 kit/.claude/ is refused when the configuration on origin/main is not JSON', async () => {
  world = await pathsWorld({ agreed: false, line: 'kit/.claude/', mainFiles: { 'autopilot.config.json': '{' } });

  await assertNeitherWay(world, ownerOnly('kit/.claude/', FLOOR, 'autopilot.config.json'));
});

test('a folder that holds a file of the kit lock is refused, and so is every entry when that lock cannot be read', async () => {
  world = await pathsWorld({ agreed: false, line: 'kit/.claude/', mainFiles: { 'autopilot-kit.lock.json': JSON.stringify({ files: { 'kit/.claude/Locked.md': 'a' } }) } });
  await assertNeitherWay(world, ownerOnly('kit/.claude/', FLOOR, 'autopilot-kit.lock.json'));
  await world.close();

  world = await pathsWorld({ agreed: false, line: 'kit/.claude/', mainFiles: { 'autopilot-kit.lock.json': '{' } });
  await assertNeitherWay(world, ownerOnly('kit/.claude/', FLOOR, 'autopilot-kit.lock.json'));
});

test('a plan with no Owner paths line reads no configuration of origin/main', async () => {
  world = await pathsWorld({ agreed: false, line: null, mainFiles: { 'autopilot.config.json': '{' } });

  const answer = await world.plan(PARENT, '--agreed-in-chat');

  assert.deepEqual(answer.source, HASHES);
  assert.equal((await world.agree()).ok, true);
});
