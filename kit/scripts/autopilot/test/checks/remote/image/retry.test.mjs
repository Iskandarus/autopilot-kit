import { COMMIT, environment, ownFolder, ownLines, reset, runOnClock, serveCounted } from './support.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const appendTo = (file) => [process.execPath, '-e', "require('node:fs').appendFileSync(process.argv[1], 'x')", file];

const unavailable = (response) => {
  response.statusCode = 503;
  response.end('<Code>SlowDown</Code>');
};

const forbidden = (response) => {
  response.statusCode = 403;
  response.end('<Code>AccessDenied</Code>');
};

test('TC-entrypoint-failure-01 a connection reset twice and then served runs the command once after waits of 2 and 4 seconds', async (t) => {
  const marker = join(ownFolder(), 'ran');
  const { url, requests } = await serveCounted(t, (response, n) => (n < 3 ? reset(response) : response.end(COMMIT)));

  const { code, stderr, clock } = await runOnClock(appendTo(marker), environment(url));

  assert.equal(code, 0);
  assert.equal(requests(), 3);
  assert.deepEqual(clock.sleeps, [2000, 4000]);
  assert.equal(stderr, '');
  assert.equal(readFileSync(marker, 'utf8'), 'x');
});

const FAILURES = [
  { name: '(a) HTTP 503 every time', answer: unavailable, limit: '60', requests: 3, now: 6000, code: 120, line: /\(HTTP 503 after 3 tries\)\n$/, sleeps: [2000, 4000] },
  { name: '(b) HTTP 403', answer: forbidden, limit: '60', requests: 1, now: 0, code: 120, line: /\(HTTP 403\)\n$/, sleeps: [] },
  { name: '(c) HTTP 503 every time with a limit of 5 seconds', answer: unavailable, limit: '5', requests: 2, now: 5000, code: 124, line: /the limit of 5 seconds was reached\n$/, sleeps: [2000, 5000] },
];

for (const { name, answer, limit, requests: expected, now, code: exitCode, line, sleeps } of FAILURES) {
  test(`TC-entrypoint-failure-02 ${name} ends with ${exitCode}, one line, no URL and no command`, async (t) => {
    const marker = join(ownFolder(), 'ran');
    const { url, requests } = await serveCounted(t, answer);

    const { code, stderr, clock } = await runOnClock(appendTo(marker), environment(url, { AUTOPILOT_LIMIT_SECONDS: limit }));

    assert.equal(code, exitCode);
    assert.equal(requests(), expected);
    assert.equal(clock.now(), now);
    assert.deepEqual(clock.sleeps, sleeps);
    assert.equal(ownLines(stderr).length, 1);
    assert.equal(stderr, `${ownLines(stderr)[0]}\n`);
    assert.match(stderr, line);
    assert.equal(stderr.includes('SECRETSIG') || stderr.includes(url), false);
    assert.equal(existsSync(marker), false);
  });
}
