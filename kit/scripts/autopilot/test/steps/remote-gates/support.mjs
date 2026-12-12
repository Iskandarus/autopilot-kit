// The fixture of the remote-gates cases: the sandbox project with a remote section where `ruff check .` is cheap, the fake `aws` chained in front of the fake GitHub, and the clock and signals the gates hand the remote step.

import { EventEmitter } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { validConfig } from '../../../config/load.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { answered, fakeAws, remoteConfig } from '../../checks/remote/support.mjs';

export const PYTEST = 'pytest -q';
export const NODE_TEST = 'node --test';
export const FORM = 'node scripts/check-repo-form.mjs';

/** The sandbox configuration with or without the remote section, `ruff check .` cheap, and with `extra` a second heavy check, `node --test`; `limitMinutes` sets the limit of `pytest -q`. */
export function gateConfig({ remote = true, extra = false, limitMinutes = null } = {}) {
  const raw = remote ? remoteConfig() : sandboxConfig();
  const [ruff, pytest] = raw.checks.areas[0].checks;
  ruff.cheap = true;
  if (limitMinutes) pytest.timeoutMinutes = limitMinutes;
  if (extra) raw.checks.areas[0].checks.push({ run: ['node', '--test'] });
  return validConfig(raw);
}

function gitFor(inner) {
  return (command, args, options) => {
    if (command === 'git' && args[0] === 'rev-parse' && args.includes('--verify')) return answered(`${args.at(-1).replace('^{commit}', '')}\n`);
    if (command === 'git' && args[0] === 'archive') {
      writeFileSync(args[args.indexOf('-o') + 1], `archive of ${args.at(-1)}`);
      return answered();
    }
    return inner(command, args, options);
  };
}

/** The fake `aws` in front of the fake GitHub of `github`, its calls noted in `github.commands` as `aws <service> <operation>` in order; `context` gets the clock and signals the remote step runs on. */
export function chainAws(github, context, { script, clock = fakeClock() } = {}) {
  const inner = replaceRunner(null);
  const fake = fakeAws({ clock, script, next: gitFor(inner), onCall: (call) => github.commands.push(`aws ${call.op}`) });
  const signals = new EventEmitter();
  context.remoteClock = { now: clock.now, sleep: clock.sleep, signals };
  return Object.assign(fake, { signals, clock });
}

/** The commit an uploaded archive was made of. */
export const archivedCommit = (fake) => gunzipSync([...fake.uploads.values()].at(-1)).toString().replace('archive of ', '');

export const readLog = (path) => readFileSync(path, 'utf8');

export const noVerdictLines = (text) => text.split('\n').filter((line) => line.includes('gave no verdict'));
