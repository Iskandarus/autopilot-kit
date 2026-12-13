// The fixture of the remote-gates cases: the sandbox project with a remote section where `ruff check .` is cheap, the fake `aws` chained in front of the fake GitHub, the clock and signals the gates hand the remote step, and the world of a `ready` on them.

import { EventEmitter } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { answered, fakeAws, remoteConfig, restoreRunner } from '../../checks/remote/support.mjs';
import { BRANCH, C1, ISSUE, PR, arrange, historyLines, testQueue } from '../ready/support.mjs';

export const PYTEST = 'pytest -q';
export const NODE_TEST = 'node --test';
export const FORM = 'node scripts/check-repo-form.mjs';

/** The sandbox configuration with or without the remote section, `ruff check .` cheap, with `extra` a second heavy check, `node --test`, and with `web` a second area whose one check is `pytest -q` too; `limitMinutes` sets the limit of `pytest -q`. */
export function gateConfig({ remote = true, extra = false, web = false, limitMinutes = null } = {}) {
  const raw = remote ? remoteConfig() : sandboxConfig();
  const [ruff, pytest] = raw.checks.areas[0].checks;
  ruff.cheap = true;
  if (limitMinutes) pytest.timeoutMinutes = limitMinutes;
  if (extra) raw.checks.areas[0].checks.push({ run: ['node', '--test'] });
  if (web) raw.checks.areas.push({ folder: 'web', paths: ['web/'], checks: [{ run: ['pytest', '-q'] }] });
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

/** Opens a world where `ready` finds a pull request that changes `paths`, under `gateConfig(config)` with the fake `aws` on `script`, on the clock of the queue with `oneClock`, and answers it with its readers; `close()` puts everything back. */
export async function readyWorld({ config = {}, world: options = {}, paths = ['api/x.py'], script, oneClock = false } = {}) {
  const previous = useConfig(gateConfig(config));
  const world = await arrange({ pulls: { [PR]: { branch: BRANCH, head: C1, files: paths } }, changed: paths, ...options });
  const queued = testQueue({ stepped: true });
  world.context.queue = queued.queue;
  const fake = chainAws(world.github, world.context, { script, ...(oneClock ? { clock: queued.clock } : {}) });
  return {
    ...world,
    fake,
    queued,
    logText: () => readLog(join(world.github.commonDir, 'autopilot', 'logs', `ready-${ISSUE}-abc1234.log`)),
    places: () => historyLines(queued.dir).filter((line) => line.what?.startsWith('ready ')),
    localRuns: () => world.github.commands.filter((line) => line === PYTEST || line === NODE_TEST),
    close() {
      restoreRunner();
      useConfig(previous);
      return world.service.close();
    },
  };
}
