import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { ENTRY, REMOTE, SHORT, removeAccounts, restoreRunner, writeAccounts } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { world } from '../in-cloud/support.mjs';
import { logOf, runOut, textAt } from './support.mjs';

afterEach(() => {
  restoreRunner();
  removeAccounts();
});

const A = "write('a.json', '0123456789');\n";
const THREE_CHUNKS = `${A}write('b.json', 'b'.repeat(9000));`;
const without = (pattern) => (lines) => {
  const at = lines.findIndex((line) => pattern.test(line));
  return lines.filter((_, index) => index !== at);
};

const MISSED = [
  { name: 'not made', body: A, reason: 'the run made no such file' },
  { name: 'of 1048577 bytes', body: `${A}write('b.json', Buffer.alloc(1048577));`, reason: 'it is larger than the limit of 1 MiB' },
  { name: 'a folder', body: `${A}write('b.json/c.json', '');`, before: "fs.rmSync('b.json', { force: true });\n", reason: 'it is no file' },
  { name: 'with a chunk missing in every read', body: THREE_CHUNKS, logOf: without(/:1:data:/), reason: 'it came back cut', reads: [0, 5000, 15000] },
  { name: 'with its end missing in every read', body: THREE_CHUNKS, logOf: without(/:1:end:/), reason: 'it came back cut', reads: [0, 5000, 15000] },
  { name: 'holding a name of the account', body: `${A}write('b.json', '{"bucket":"${REMOTE.bucket}"}');`, reason: 'it holds a name of the cloud account' },
];

/** The world of the cases: b.json holds `old`, and the account comes from the machine's file. */
function worldWithOld() {
  writeAccounts({ main: ENTRY });
  const { root, api } = world({ remote: SHORT });
  writeFiles(api, { 'b.json': 'old' });
  return { root, api };
}

for (const { name, body, before = "fs.rmSync('b.json', { force: true });\n", logOf: cut, reason, reads = [0] } of MISSED) {
  test(`TC-cloud-run-outputs-03 an output ${name} is named, the other is written and the run ends with 1`, async () => {
    const { api } = worldWithOld();

    const ended = await runOut(api, ['a.json', 'b.json'], before + body, { logOf: cut });

    assert.equal(ended.ran.code, 0, ended.ran.stderr);
    assert.equal(ended.code, 1, ended.stderr.join('\n'));
    assert.equal(textAt(join(api, 'a.json')), '0123456789');
    assert.equal(textAt(join(api, 'b.json')), 'old');
    assert.ok(ended.stderr.includes('resources run: brought back api/a.json (10 bytes)'));
    assert.ok(ended.stderr.includes(`resources run: output api/b.json not brought back: ${reason}`), ended.stderr.join('\n'));
    assert.ok(ended.last.startsWith('resources run: passed in the cloud, but 1 of 2 outputs did not come back ('), ended.last);
    const calls = ended.fake.of('logs get-log-events').map(({ at }) => at);
    assert.deepEqual(calls.map((at) => at - calls[0]), reads);
    assert.equal(`${ended.stdout}${logOf(ended)}`.includes('autopilot-output-'), false);
  });
}

test('TC-cloud-run-outputs-03 an end line that comes only with the read after 5 s is enough', async () => {
  const { api } = worldWithOld();
  const late = (lines, read) => (read === 0 ? without(/:1:end:/)(lines) : lines);

  const ended = await runOut(api, ['a.json', 'b.json'], THREE_CHUNKS, { logOf: late });

  assert.equal(ended.code, 0, ended.stderr.join('\n'));
  assert.equal(textAt(join(api, 'b.json')), 'b'.repeat(9000));
  assert.equal(ended.fake.of('logs get-log-events').length, 2);
});

test('a chunk changed on its way back is cut, and a folder in the place of the output stays', async () => {
  const { api } = worldWithOld();
  writeFiles(api, { 'kept/inner.txt': 'inner' });
  const changed = (lines) => lines.map((line) => line.replace(/(:1:data:)bbbb|(:1:data:)YmJi/, '$1$2YmJj'));

  const ended = await runOut(api, ['kept', 'b.json'], "fs.rmSync('kept', { recursive: true });\nwrite('kept', 'x');\nwrite('b.json', 'b'.repeat(9000));", { logOf: changed });

  assert.equal(ended.code, 1);
  assert.ok(ended.stderr.includes('resources run: output api/kept not brought back: its place in the worktree is no file'), ended.stderr.join('\n'));
  assert.ok(ended.stderr.includes('resources run: output api/b.json not brought back: it came back cut'), ended.stderr.join('\n'));
  assert.deepEqual([textAt(join(api, 'kept', 'inner.txt')), textAt(join(api, 'b.json'))], ['inner', 'old']);
  assert.deepEqual(readdirSync(api).filter((name) => name.includes('autopilot-output')), []);
});
