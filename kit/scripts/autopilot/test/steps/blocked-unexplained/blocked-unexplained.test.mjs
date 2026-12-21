import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const services = [];

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
});

const closed = { state: 'CLOSED', labels: [] };
const open = (title) => ({ state: 'OPEN', labels: [], ...(title ? { title } : {}) });
const blockedByLine = (number) => `gh api repos/{owner}/{repo}/issues/${number}/dependencies/blocked_by`;

async function start(options) {
  const service = await fakeService();
  services.push(service);
  const github = fakeGitHub({ journal: [], ...options });
  const result = await steps.start({ ...mainFolder(), service: service.client() });
  return { result, github };
}

const baseline = async () => (await start({})).result;

test('TC-owner-waits-in-bot-01 lists a Blocked card with no open blocker and leaves out one an open issue blocks', async () => {
  const { result } = await start({ board: { 20: 'Blocked', 21: 'Blocked', 22: 'Todo' }, issues: { 20: open('Trust the trial folder'), 21: open(), 22: open() }, blockers: { 21: [[30, 'open']] } });

  assert.deepEqual(result.blockedWithoutBlocker, [{ number: 20, title: 'Trust the trial folder' }]);
  assert.equal(result.ok, (await baseline()).ok);
  assert.equal(result.blockedNotRead, undefined);
});

test('TC-owner-waits-in-bot-02 leaves out a closed blocker alone, a card of another repository and a closed issue', async () => {
  const { result } = await start({
    board: { 40: 'Blocked', 42: 'Blocked', 45: 'Blocked', 46: 'Blocked' },
    issues: { 40: open('Only closed'), 41: closed, 42: open(), 43: closed, 44: open(), 45: open('Elsewhere'), 46: closed },
    blockers: { 40: [[41, 'closed']], 42: [[43, 'closed'], [44, 'open']] },
    cardRepositories: { 45: 'other-owner/other-repo' },
  });

  assert.deepEqual(result.blockedWithoutBlocker, [{ number: 40, title: 'Only closed' }]);
});

test('TC-owner-waits-in-bot-03 names the card whose blockers are not read and still lists the others', async () => {
  const { result, github } = await start({ board: { 50: 'Blocked', 51: 'Blocked' }, issues: { 50: open('Refused'), 51: open('No blocker') }, restFailures: { [blockedByLine(50)]: ['gh: Not Found (HTTP 404)'] } });
  const calm = (await start({ board: { 50: 'Blocked', 51: 'Blocked' }, issues: { 50: open('Refused'), 51: open('No blocker') } })).result;

  assert.deepEqual(result.blockedWithoutBlocker, [{ number: 51, title: 'No blocker' }]);
  assert.match(result.blockedNotRead, /^[^\n]*\b50\b[^\n]*$/);
  assert.equal(result.ok, calm.ok);
  assert.deepEqual(result.warnings, calm.warnings);
  assert.equal(github.restCalls.filter(({ line }) => line === blockedByLine(50)).length, 1);
});

test('TC-owner-waits-in-bot-04 answers neither key and reads no blocked_by with no Blocked card', async () => {
  const { result, github } = await start({ board: { 60: 'Todo' }, issues: { 60: open() } });

  assert.equal('blockedWithoutBlocker' in result, false);
  assert.equal('blockedNotRead' in result, false);
  assert.equal(github.restCalls.some(({ line }) => line.includes('blocked_by')), false);
});

test('TC-owner-waits-in-bot-05 keeps SKILL.md within its limit and says what to do with a wait for the owner and with blockedWithoutBlocker', () => {
  const read = (path) => readFileSync(new URL(`../../../../../.claude/skills/autopilot/${path}`, import.meta.url), 'utf8');
  const skill = read('SKILL.md');
  const owner = read('references/steps/owner.md');
  const row = skill.split('\n').find((line) => line.startsWith('| Blocked |'));
  const blockedText = `${row}\n${owner}`;
  const startText = read('references/session/start.md');

  assert.ok(Buffer.byteLength(skill, 'utf8') <= 49152);
  assert.match(blockedText, /own action/);
  assert.match(blockedText, /`ask N`|`ask`/);
  assert.match(blockedText, /`depend/);
  const section = startText.slice(startText.indexOf('blockedWithoutBlocker'));
  assert.ok(startText.includes('blockedWithoutBlocker'));
  assert.match(section, /`ask N`/);
  assert.match(section, /`depend/);
});
