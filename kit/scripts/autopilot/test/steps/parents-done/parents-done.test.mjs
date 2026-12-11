import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const services = [];

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
});

const closed = { state: 'CLOSED', labels: [] };
const open = (title) => ({ state: 'OPEN', labels: [], ...(title ? { title } : {}) });

async function start({ restRefusal, ...options }) {
  const service = await fakeService();
  services.push(service);
  const journal = [];
  const github = fakeGitHub({ journal, ...options });
  github.restRefusal = restRefusal ?? null;
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  const result = await steps.start(context);
  return { result, github };
}

const listCalls = (model) => model.restCalls.filter(({ line }) => / repos\/\{owner\}\/\{repo\}\/issues -F /.test(line));
const baseline = async () => (await start({})).result;

test('TC-parents-done-at-start-01 names an open parent whose parts are all closed, with its title, column and part count', async () => {
  const { result } = await start({ board: { 40: 'Todo' }, issues: { 40: open('Reports epic'), 41: closed, 42: closed }, parents: { 41: 40, 42: 40 } });

  assert.deepEqual(result.parentsDone, [{ number: 40, title: 'Reports epic', column: 'Todo', parts: 2 }]);
  assert.equal(result.ok, (await baseline()).ok);
  assert.equal(result.parentsDoneNotRead, undefined);
});

test('TC-parents-done-at-start-02 leaves out a parent with an open part and an issue with no parts', async () => {
  const { result } = await start({
    board: { 50: 'Todo', 60: 'Todo', 61: 'Backlog' },
    issues: { 50: open(), 51: closed, 52: open(), 60: open(), 61: open('Done parent'), 62: closed, 63: closed },
    parents: { 51: 50, 52: 50, 62: 61, 63: 61 },
  });

  assert.deepEqual(result.parentsDone, [{ number: 61, title: 'Done parent', column: 'Backlog', parts: 2 }]);
});

test('TC-parents-done-at-start-03 leaves out a closed parent and lists one that is not on the board with an empty column', async () => {
  const { result } = await start({
    board: { 70: 'Done' },
    issues: { 70: closed, 71: closed, 72: closed, 80: open('Off board'), 81: closed, 82: closed },
    parents: { 71: 70, 72: 70, 81: 80, 82: 80 },
  });

  assert.deepEqual(result.parentsDone, [{ number: 80, title: 'Off board', column: '', parts: 2 }]);
});

test('an open parent in Done is listed with its column, and a pull request is never listed', async () => {
  const { result } = await start({
    board: { 90: 'Done' },
    issues: { 90: open('Late'), 91: closed, 95: { ...open(), pull: true }, 96: closed },
    parents: { 91: 90, 96: 95 },
  });

  assert.deepEqual(result.parentsDone, [{ number: 90, title: 'Late', column: 'Done', parts: 1 }]);
});

test('TC-parents-done-at-start-04 reads the second page of 105 open issues in two REST list calls', async () => {
  const issues = { 3: open('Deep parent'), 2: closed };
  for (let number = 200; number >= 97; number -= 1) issues[number] = open();
  const { result, github } = await start({ board: { 3: 'Todo' }, issues, parents: { 2: 3 } });

  assert.equal(Object.values(issues).filter((issue) => issue.state === 'OPEN').length, 105);
  assert.deepEqual(result.parentsDone, [{ number: 3, title: 'Deep parent', column: 'Todo', parts: 1 }]);
  const lines = listCalls(github).map(({ line }) => line);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /-F per_page=100 -F page=1$/);
  assert.match(lines[1], /-F per_page=100 -F page=2$/);
});

test('TC-parents-done-at-start-05 a refused list adds parentsDoneNotRead and no warning, and the rest of start is printed', async () => {
  const normal = await baseline();
  const { result } = await start({ restRefusal: 'gh: API rate limit exceeded (HTTP 403)\nsecond line' });

  assert.equal('parentsDone' in result, false);
  assert.equal(result.parentsDoneNotRead, 'gh: API rate limit exceeded (HTTP 403)');
  assert.doesNotMatch(result.parentsDoneNotRead, /\n/);
  assert.deepEqual(result.warnings, normal.warnings);
  assert.equal(result.ok, normal.ok);
  assert.equal(typeof result.journal, 'string');
  assert.ok(Array.isArray(result.decisions));
  assert.ok(Array.isArray(result.handoffMissing));
});

test('with no issue to list start prints an empty parentsDone', async () => {
  const { result } = await start({});

  assert.deepEqual(result.parentsDone, []);
});
