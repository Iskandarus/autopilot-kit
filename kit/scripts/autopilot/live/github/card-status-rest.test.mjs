// The live check of the Status of a card through REST, against a fake gh: what it reads, the one value it writes and when it stops without writing.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCardStatus, readStatus, splitAnswer, statusBody } from './card-status-rest.mjs';

const OPTIONS = [{ id: 'a1', name: { raw: 'Todo' } }, { id: 'b2', name: { raw: 'In review' } }];
const FIELD = { id: 101, name: 'Status', data_type: 'single_select', options: OPTIONS };
const reply = (code, body, extra = '') => ({ ok: code < 400, stdout: `HTTP/2.0 ${code} X\r\nX-Ratelimit-Resource: core\r\n${extra}\r\n${JSON.stringify(body)}`, stderr: code < 400 ? '' : 'gh: refused' });
const card = (issue, status) => ({ id: 900 + issue, content_type: 'Issue', content: { number: issue }, archived_at: null, fields: [{ id: 101, name: 'Status', value: status === null ? null : { id: status, name: { raw: status } } }, { id: 102, name: 'Agent', value: 'core' }] });

function fakeGh({ status = 'b2', filterGivesNothing = false, patchCode = 200, fields = [FIELD] } = {}) {
  const sent = [];
  const items = [card(1, 'a1'), card(259, status)];
  const send = (args, input) => {
    const [, , , method, path] = args;
    sent.push({ method, path, input, args });
    if (path === 'rate_limit') return reply(200, { resources: { core: { limit: 5000, used: 1, remaining: 4999, reset: 1 }, graphql: { limit: 5000, used: 2, remaining: 4998, reset: 1 } } });
    if (path.endsWith('/fields')) return reply(200, fields);
    if (path.endsWith('/items')) return reply(200, args.includes('q=259') && !filterGivesNothing ? [items[1]] : args.includes('q=259') ? [] : items);
    if (method === 'PATCH') return reply(patchCode, patchCode < 400 ? items[1] : { message: 'Forbidden' });
    if (!args.includes('fields=101')) return reply(200, { ...items[1], fields: [{ id: 100, name: 'Title', value: 'x' }] });
    return reply(200, items[1]);
  };
  return { send, sent };
}

const run = (options) => {
  const gh = fakeGh(options);
  const lines = [];
  const result = checkCardStatus({ send: gh.send, print: (line) => lines.push(line), owner: 'someone', number: 7, issue: 259 });
  return { ...gh, lines, result };
};

test('splitAnswer reads the status line, the headers and the body', () => {
  const answer = splitAnswer('HTTP/2.0 403 Forbidden\r\nX-Ratelimit-Resource: projects\r\n\r\n{"message":"no"}');
  assert.deepEqual(answer, { code: 403, reason: 'Forbidden', headers: { 'x-ratelimit-resource': 'projects' }, body: '{"message":"no"}' });
});

test('the filter finds the card, the Status is written back once and nothing else is sent', () => {
  const { sent, result, lines } = run();
  const writes = sent.filter((call) => call.method !== 'GET');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].method, 'PATCH');
  assert.equal(writes[0].path, 'users/someone/projectsV2/7/items/1159');
  assert.deepEqual(JSON.parse(writes[0].input), { fields: [{ id: 101, value: 'b2' }] });
  assert.equal(sent.filter((call) => call.path.endsWith('/items')).length, 1);
  assert.equal(result.wrote, true);
  assert.equal(result.same, true);
  assert.ok(lines.some((line) => line.includes('extra pages read: 0')));
  assert.ok(lines.some((line) => line.includes('resource=core')));
});

test('the pages are read only when the filter gives nothing', () => {
  const { sent, result } = run({ filterGivesNothing: true });
  assert.equal(sent.filter((call) => call.path.endsWith('/items')).length, 2);
  assert.equal(result.itemFound, true);
  assert.equal(result.wrote, true);
});

test('a refused write is printed whole and the check goes on to the reads that are left', () => {
  const { sent, result, lines } = run({ patchCode: 403 });
  assert.equal(result.wrote, false);
  assert.ok(lines.some((line) => line.includes('the whole message: {"message":"Forbidden"} | gh: refused')));
  assert.equal(sent.at(-1).path, 'rate_limit');
});

test('an empty Status is not written', () => {
  const { sent, result } = run({ status: null });
  assert.equal(sent.some((call) => call.method === 'PATCH'), false);
  assert.equal(result.wrote, false);
});

test('a card of another Status field shape is told for certain only when one option matches', () => {
  assert.equal(readStatus({ fields: [{ id: 101, name: 'Status', value: { name: 'In review' } }] }, FIELD).option.id, 'b2');
  assert.match(readStatus({ fields: [{ id: 101, name: 'Status', value: { id: 'zz', name: { raw: 'Nope' } } }] }, FIELD).reason, /matches no single option/);
  assert.deepEqual(statusBody(FIELD, OPTIONS[1]), { fields: [{ id: 101, value: 'b2' }] });
});
