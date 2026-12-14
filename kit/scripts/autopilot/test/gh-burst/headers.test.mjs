import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLimitHeaders } from '../../gh-burst/headers.mjs';
import { HEADERS_LEFT, HEADERS_SPENT } from '../support/rate-limit.mjs';

const SPENT = { limit: 5000, used: 5000, remaining: 0, reset: 1797252826, resource: 'graphql' };

test('TC-rate-limit-own-counter-05 the headers of a refused call are read with their numbers', () => {
  assert.deepEqual(parseLimitHeaders(HEADERS_SPENT.stdout), SPENT);
  assert.deepEqual(parseLimitHeaders(HEADERS_LEFT.stdout), { ...SPENT, used: 1000, remaining: 4000 });
  assert.equal(parseLimitHeaders(HEADERS_SPENT.stdout.replace(/X-Ratelimit-Reset: \d+/, 'X-Ratelimit-Reset: 8640000000001')), null);
});

test('TC-rate-limit-own-counter-05 the names are read whatever their case', () => {
  const lower = HEADERS_SPENT.stdout.replace(/X-Ratelimit-[A-Za-z]+/g, (name) => name.toLowerCase());

  assert.deepEqual(parseLimitHeaders(lower), SPENT);
  assert.equal(parseLimitHeaders(lower).remaining, 0);
});

test('TC-rate-limit-own-counter-05 the last response of the text counts, after a 100 block and with CRLF line ends', () => {
  const text = `HTTP/2.0 100 Continue\r\n\r\n${HEADERS_SPENT.stdout.replace(/\n/g, '\r\n')}`;

  assert.deepEqual(parseLimitHeaders(text), SPENT);
  assert.deepEqual(parseLimitHeaders(`${HEADERS_LEFT.stdout}\n\n${HEADERS_SPENT.stdout}`), SPENT);
});

test('TC-rate-limit-own-counter-05 a header block with no Remaining, a status line alone and an empty text read nothing', () => {
  const withoutRemaining = HEADERS_SPENT.stdout.replace(/X-Ratelimit-Remaining: 0\n/, '');

  assert.equal(parseLimitHeaders(withoutRemaining), null);
  assert.equal(parseLimitHeaders('HTTP/2.0 502 Bad Gateway\n'), null);
  assert.equal(parseLimitHeaders(''), null);
  assert.equal(parseLimitHeaders(undefined), null);
});
