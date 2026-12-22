import '../../support/temp.mjs';
import { cli, linesOf, projectAtH0, projectCli, source, tempListing } from './fixture.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lockOf, porcelain, snapshot } from '../support.mjs';

function unchangedAfter(args) {
  const root = projectAtH0();
  const state = () => ({ files: snapshot(root), status: porcelain(root), temp: tempListing() });
  const before = state();
  const result = cli(projectCli(root), ['update', ...args], { cwd: root });
  assert.deepEqual(state(), before);
  assert.equal(lockOf(root).tag, 'h0');
  return { root, result };
}

const given = [
  { options: ['--json', '--allow-replace'], passed: ['--json', '--allow-replace'] },
  { options: ['--allow-replace'], passed: ['--allow-replace'] },
  { options: [], passed: [] },
];

for (const { options, passed } of given) {
  test(`TC-update-replaces-allowed-06 the installer of the target tag gets the six arguments and exactly the options given: ${options.join(' ') || 'none'}`, () => {
    const { root, result } = unchangedAfter(['--ref', 'hs', ...options]);

    assert.equal(result.code, 3, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).args, ['update', '--from', source.url, '--ref', 'hs', '--project', root, ...passed]);
  });
}

const refusal = (option) => `the installer of hs-plain does not take ${option}: run the update without it`;

for (const options of [['--json'], ['--allow-replace'], ['--json', '--allow-replace']]) {
  test(`TC-update-replaces-allowed-06 a target tag whose contract lists no options refuses ${options.join(' ')} and its installer is not started`, () => {
    const { result } = unchangedAfter(['--ref', 'hs-plain', ...options]);

    assert.equal(result.code, 1, result.stdout);
    assert.deepEqual(linesOf(result.stderr), ['kit: update refused, nothing changed:', ...options.map((option) => `- ${refusal(option)}`)]);
    assert.doesNotMatch(result.stdout, /entrySha256/);
    if (options.includes('--json')) assert.deepEqual(JSON.parse(result.stdout).reasons, options.map(refusal));
    else assert.equal(result.stdout, '');
  });
}

test('a target tag whose contract lists no options still gets a plain update', () => {
  const { result } = unchangedAfter(['--ref', 'hs-plain']);

  assert.equal(result.code, 3, result.stderr);
});
