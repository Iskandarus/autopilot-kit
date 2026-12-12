import { entrypoint, environment, ownLines, serveCommit } from './support.mjs';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { runCheck } from '../../../../checks/remote/image/entrypoint.mjs';

const node = (script) => [process.execPath, '-e', script];

const PROBE = `
const { existsSync, readFileSync } = require('node:fs');
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
console.log(JSON.stringify({ folder: process.cwd(), probe: read('probe.txt'), manifest: read('package.json'), url: String(process.env.AUTOPILOT_ARCHIVE_URL) }));
`;

const FOLDERS = [
  ['a/b', { AUTOPILOT_CHECK_FOLDER: 'a/b' }, /[\\/]a[\\/]b$/, { probe: '42', manifest: null }],
  ['an empty folder', { AUTOPILOT_CHECK_FOLDER: '' }, /[\\/]commit$/, { probe: null, manifest: '{"name":"probe"}' }],
  ['no folder', { AUTOPILOT_CHECK_FOLDER: undefined }, /[\\/]commit$/, { probe: null, manifest: '{"name":"probe"}' }],
];

for (const [name, fields, folder, files] of FOLDERS) {
  test(`TC-kit-check-image-01 the command runs in the unpacked archive with ${name} and gets no URL`, async (t) => {
    const { code, stdout, stderr } = await entrypoint(node(PROBE), environment(await serveCommit(t), fields));
    assert.equal(stderr, '');
    assert.equal(code, 0);
    const seen = JSON.parse(stdout);
    assert.match(seen.folder, folder);
    assert.deepEqual({ probe: seen.probe, manifest: seen.manifest }, files);
    assert.equal(seen.url, 'undefined');
  });
}

for (const expected of [0, 1, 7, 255]) {
  test(`TC-kit-check-image-02 a command that exits with ${expected} gives that code and both its streams unchanged`, async (t) => {
    const script = `process.stdout.write('one\\n'); process.stderr.write('two\\n'); process.exitCode = ${expected};`;
    const { code, stdout, stderr } = await entrypoint(node(script), environment(await serveCommit(t)));
    assert.deepEqual({ code, stdout, stderr }, { code: expected, stdout: 'one\n', stderr: 'two\n' });
  });
}

test('TC-kit-check-image-05 a command the image does not hold gives 127 and one line', async (t) => {
  const { code, stdout, stderr } = await entrypoint(['no-such-binary-xyz'], environment(await serveCommit(t)));
  assert.equal(code, 127);
  assert.equal(stdout, '');
  assert.equal(stderr, 'autopilot-entrypoint: the command "no-such-binary-xyz" could not be started (ENOENT)\n');
});

test('TC-kit-check-image-05 a command that ends itself with SIGKILL gives 137', { skip: process.platform === 'win32' && 'POSIX only' }, async (t) => {
  const { code, stderr } = await entrypoint(node("process.kill(process.pid, 'SIGKILL')"), environment(await serveCommit(t)));
  assert.equal(code, 137);
  assert.deepEqual(ownLines(stderr), []);
});

async function inProcess(t, command) {
  let stderr = '';
  const code = await runCheck(command, { env: environment(await serveCommit(t)), err: (text) => { stderr += text; } });
  return { code, stderr };
}

for (const refusal of ['ENAMETOOLONG', 'E2BIG']) {
  test(`TC-kit-check-image-07 a command whose start throws ${refusal} gives 127 and one line`, async (t) => {
    const start = t.mock.method(childProcess, 'spawn', () => {
      throw Object.assign(new Error(`spawn ${refusal}`), { code: refusal });
    });
    syncBuiltinESMExports();
    t.after(() => {
      start.mock.restore();
      syncBuiltinESMExports();
    });
    assert.deepEqual(await inProcess(t, ['tool']), { code: 127, stderr: `autopilot-entrypoint: the command "tool" could not be started (${refusal})\n` });
  });
}

test('TC-kit-check-image-07 an argument longer than the system takes gives 127 and one line', async (t) => {
  const { code, stderr } = await inProcess(t, [process.execPath, '-e', '', 'x'.repeat(2 * 1024 * 1024)]);
  assert.equal(code, 127);
  assert.equal(ownLines(stderr).length, 1);
  assert.match(stderr, /could not be started \((ENAMETOOLONG|E2BIG)\)\n$/);
});

test('the arguments of the command reach it as they are, with no shell between', async (t) => {
  const given = ['a b', '"quoted"', '$HOME', '*', '', 'kit/**/*.test.mjs', '; exit 3'];
  const { code, stdout } = await entrypoint([...node('console.log(JSON.stringify(process.argv.slice(1)))'), '--', ...given], environment(await serveCommit(t)));
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(stdout), given);
});
