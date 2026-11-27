import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { ConfigError, loadConfig, validConfig } from '../../../config/load.mjs';
import { baselineChecks, readyChecks, runGate } from '../../../gates.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { OWN_ROOT, sandboxConfig } from '../support.mjs';

const QUALITY = join(OWN_ROOT, '.claude', 'skills', 'autopilot', 'references', 'quality.md');

let previous = null;

afterEach(() => {
  replaceRunner(null);
  useConfig(previous);
});

function limited() {
  const raw = sandboxConfig();
  raw.checks.always = [{ name: 'node --test', run: ['node', '--test'], ownTemp: true, timeoutMinutes: 60 }];
  raw.checks.areas[0].checks[0].timeoutMinutes = 5;
  return raw;
}

function recordedLimits(checks, log) {
  const calls = [];
  replaceRunner((command, args, options = {}) => {
    calls.push({ line: [command, ...args].join(' '), timeoutMs: options.timeoutMs, ownTemp: options.env !== undefined });
    return { ok: true, status: 0, timedOut: false, stdout: '', stderr: '' };
  });
  assert.deepEqual(runGate(checks, log), { failures: [], timedOut: [] });
  return calls;
}

test('TC-check-timeout-tree-04 each check runs to the limit it names, and one that names none to 30 minutes, for baseline and for ready', () => {
  const { root } = mainFolder();
  previous = useConfig(validConfig(limited()));
  const log = join(root, 'checks.log');

  assert.deepEqual(recordedLimits(baselineChecks(root), log), [
    { line: 'ruff check .', timeoutMs: 300000, ownTemp: false },
    { line: 'pytest -q', timeoutMs: 1800000, ownTemp: false },
    { line: 'node --test', timeoutMs: 3600000, ownTemp: true },
    { line: 'node scripts/check-repo-form.mjs', timeoutMs: 1800000, ownTemp: false },
  ]);
  assert.deepEqual(recordedLimits(readyChecks(root, ['api/app.py']), log), [
    { line: 'node scripts/check-repo-form.mjs', timeoutMs: 1800000, ownTemp: false },
    { line: 'ruff check .', timeoutMs: 300000, ownTemp: false },
    { line: 'pytest -q', timeoutMs: 1800000, ownTemp: false },
    { line: 'node --test', timeoutMs: 3600000, ownTemp: true },
  ]);
});

test('TC-check-timeout-tree-04 a limit that is not a finite number of minutes above 0 is refused with the path of its field', () => {
  for (const value of [0, -5, '60', true, null]) {
    for (const [field, place] of [['checks.always[0].timeoutMinutes', (raw) => raw.checks.always[0]], ['checks.areas[0].checks[1].timeoutMinutes', (raw) => raw.checks.areas[0].checks[1]]]) {
      const raw = limited();
      place(raw).timeoutMinutes = value;
      assert.throws(() => validConfig(raw), (error) => error instanceof ConfigError && error.message === `autopilot.config.json: ${field} must be a number of minutes above 0.`, `${JSON.stringify(value)} at ${field}`);
    }
  }
});

test('TC-check-timeout-tree-06 the kit config keeps 30 minutes for each check, and the quality reference names the limit and the timedOut answer', () => {
  const kit = loadConfig(OWN_ROOT);
  const checks = [kit.checks.form, ...kit.checks.always, ...kit.checks.areas.flatMap((area) => area.checks)];
  assert.ok(checks.length > 1);
  assert.deepEqual(checks.map(({ timeoutMinutes }) => timeoutMinutes), checks.map(() => 30));

  const reference = readFileSync(QUALITY, 'utf8');
  const section = (heading) => reference.split(/^## /m).find((part) => part.startsWith(heading));
  assert.match(reference, /`timeoutMinutes`/);
  assert.match(reference, /30 minutes/);
  assert.match(section('The baseline'), /`timeoutMinutes`/);
  assert.match(section('The baseline'), /`timedOut`/);
  assert.match(section('Done, before `ready`'), /`timedOut`/);
});
