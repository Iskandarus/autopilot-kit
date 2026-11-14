import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const support = (name) => pathToFileURL(join(import.meta.dirname, '..', 'support', name)).href;

const MAKES = `
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
mkdirSync(join(tmpdir(), 'one'));
mkdirSync(join(tmpdir(), 'two', 'inner'), { recursive: true });
writeFileSync(join(tmpdir(), 'one', 'file.txt'), 'kept until exit');
writeFileSync(process.env.PROBE_INFO, JSON.stringify({ temp: tmpdir(), home: process.env.HOME, made: readdirSync(tmpdir()) }));
`;

const ENDINGS = [
  { name: 'a script that ends normally', module: 'temp.mjs', ending: '', status: 0 },
  { name: 'a test that fails', module: 'temp.mjs', ending: "import { test } from 'node:test';\ntest('fails on purpose', () => { throw new Error('failed on purpose'); });\n", status: 1, viaTest: true },
  { name: 'a script that throws', module: 'temp.mjs', ending: "throw new Error('thrown on purpose');\n", status: 1 },
  { name: 'the sandbox', module: 'sandbox.mjs', ending: '', status: 0 },
];

for (const { name, module, ending, status, viaTest } of ENDINGS) {
  test(`TC-tests-clean-temp-01 a test process leaves the temp folder it was started with empty: ${name}`, () => {
    const scripts = mkdtempSync(join(tmpdir(), 'scripts-'));
    const given = mkdtempSync(join(tmpdir(), 'given-'));
    const script = join(scripts, 'probe.test.mjs');
    const info = join(scripts, 'info.json');
    writeFileSync(script, `import '${support(module)}';\n${MAKES}${ending}`);

    const { NODE_TEST_CONTEXT: _outerRun, ...outer } = process.env;
    const env = { ...outer, TEMP: given, TMP: given, TMPDIR: given, PROBE_INFO: info };
    const result = spawnSync(process.execPath, [...(viaTest ? ['--test'] : []), script], { env, encoding: 'utf8' });

    assert.equal(result.status, status, result.stderr);
    const seen = JSON.parse(readFileSync(info, 'utf8'));
    assert.ok(seen.temp.startsWith(given), `the process worked in ${seen.temp}, outside ${given}`);
    assert.match(basename(seen.temp), /^tgrm-test-probe-/);
    assert.ok(seen.made.includes('one') && seen.made.includes('two'), `the process made ${seen.made.join(', ')}`);
    if (module === 'sandbox.mjs') assert.ok(seen.home.startsWith(seen.temp), `the sandbox home ${seen.home} is outside ${seen.temp}`);
    assert.deepEqual(readdirSync(given), []);
  });
}
