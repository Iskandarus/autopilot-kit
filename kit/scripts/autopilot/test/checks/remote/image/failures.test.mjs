import { COMMIT, QUERY, brokenOff, entrypoint, environment, fullStderr, ownFolder, ownLines, runOnClock, serveCommit, served } from './support.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { runCheck } from '../../../../checks/remote/image/entrypoint.mjs';

async function closedPort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return `http://127.0.0.1:${port}/x.tar.gz${QUERY}`;
}

const forbidden = (response) => {
  response.statusCode = 403;
  response.end('<Code>AccessDenied</Code>');
};

const AGREED = [
  ['an answer of HTTP 403', 120, /HTTP 403/, (t) => served(t, forbidden)],
  ['500 bytes of text', 121, /unpacked/, (t) => served(t, (response) => response.end('x'.repeat(500)))],
  ['a tar.gz cut half-way', 121, /unpacked/, (t) => served(t, (response) => response.end(COMMIT.subarray(0, COMMIT.length / 2)))],
  ['a folder the archive does not hold', 122, /"missing"/, serveCommit, { AUTOPILOT_CHECK_FOLDER: 'missing' }],
];

const OWN = [
  ['a URL that is none', 120, /ERR_INVALID_URL/, async () => `127.0.0.1/x.tar.gz${QUERY}`],
  ['a folder outside the archive', 122, /"\.\."/, serveCommit, { AUTOPILOT_CHECK_FOLDER: '..' }],
  ['a file in place of the folder', 122, /"package\.json"/, serveCommit, { AUTOPILOT_CHECK_FOLDER: 'package.json' }],
  ['no URL', 125, /AUTOPILOT_ARCHIVE_URL/, serveCommit, { AUTOPILOT_ARCHIVE_URL: undefined }],
  ['no limit', 125, /AUTOPILOT_LIMIT_SECONDS/, serveCommit, { AUTOPILOT_LIMIT_SECONDS: undefined }],
  ['a limit of 0', 125, /AUTOPILOT_LIMIT_SECONDS/, serveCommit, { AUTOPILOT_LIMIT_SECONDS: '0' }],
];

const ON_THE_CLOCK = [
  ['TC-kit-check-image-03 a closed port', 120, /ECONNREFUSED/, closedPort],
  ['a download broken off', 120, /downloaded/, (t) => served(t, brokenOff)],
];

async function refusesWithoutStarting(t, expected, reason, urlOf, fields, { onClock = false } = {}) {
  const marker = join(ownFolder(), 'started');
  const url = await urlOf(t);
  const command = [process.execPath, '-e', "require('node:fs').writeFileSync(process.argv[1], '')", marker];
  const { code, stdout, stderr } = await (onClock ? runOnClock(command, environment(url, fields)) : entrypoint(command, environment(url, fields)));
  assert.equal(code, expected);
  if (!onClock) assert.equal(stdout, '');
  assert.equal(ownLines(stderr).length, 1);
  assert.equal(stderr, `${ownLines(stderr)[0]}\n`);
  assert.match(stderr, reason);
  assert.equal(stderr.includes('SECRETSIG') || stderr.includes(url), false);
  assert.equal(existsSync(marker), false);
}

for (const [name, expected, reason, urlOf, fields] of AGREED) {
  test(`TC-kit-check-image-03 ${name} gives ${expected} and one line without the URL, and the command never starts`, (t) =>
    refusesWithoutStarting(t, expected, reason, urlOf, fields));
}

for (const [name, expected, reason, urlOf, fields] of ON_THE_CLOCK) {
  test(`${name} gives ${expected} and one line without the URL, and the command never starts`, (t) =>
    refusesWithoutStarting(t, expected, reason, urlOf, fields, { onClock: true }));
}

for (const [name, expected, reason, urlOf, fields] of OWN) {
  test(`${name} gives ${expected} and one line without the URL, and the command never starts`, (t) =>
    refusesWithoutStarting(t, expected, reason, urlOf, fields));
}

test('TC-kit-check-image-08 a failed download gives 120 when stderr takes no line', async (t) => {
  const env = environment(await served(t, forbidden));
  assert.equal(await runCheck([process.execPath, '-e', ''], { env, err: fullStderr }), 120);
});

test('no command gives 125 and one line', async (t) => {
  const { code, stderr } = await entrypoint([], environment(await serveCommit(t)));
  assert.equal(code, 125);
  assert.equal(stderr, 'autopilot-entrypoint: no command was given\n');
});
