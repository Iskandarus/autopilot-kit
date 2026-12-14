// The fixture of the run-on cases: the world of the remote-checks cases under a configuration that names its mode and marks its checks, with the three gates called and named alike and what the queue held at each call of the fake `aws`.

import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { openState } from '../../../service/state.mjs';
import { steps } from '../../../skill.mjs';
import { remoteConfig } from '../../checks/remote/support.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { ISSUE, PR, readState } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { checksWorld } from '../remote-checks/support.mjs';

const MAIN = '5e1f00d';

/** Each gate with how it is called in a world and how it names the place of a check. */
export const GATES = [
  { gate: 'checks N', call: (world) => world.checks(), place: (name) => `checks ${ISSUE}: ${name}` },
  { gate: 'baseline', call: (world) => steps.baseline(world.context), place: (name) => `baseline ${MAIN}: ${name}` },
  { gate: 'ready', call: (world) => world.ready(), place: (name) => `ready ${ISSUE} ${PR}: ${name}` },
];

/** The sandbox project with `ruff check .` cheap, `pytest -q` and `node --test`: in the mode `runOn` when given, with room in the cloud for `vcpuAtOnce`, with the checks of `local` and `cheap` marked so, and then changed by `change`. */
export function modeConfig({ runOn, remote = true, local = [], cheap = [], short = [], vcpuAtOnce, change = () => {} } = {}) {
  const raw = remote ? remoteConfig() : sandboxConfig();
  const { checks } = raw.checks.areas[0];
  checks.push({ run: ['node', '--test'] });
  checks[0].cheap = true;
  for (const check of checks) {
    const name = check.run.join(' ');
    if (local.includes(name)) check.local = true;
    if (cheap.includes(name)) check.cheap = true;
    if (short.includes(name)) check.short = true;
  }
  if (vcpuAtOnce) raw.remote.vcpuAtOnce = vcpuAtOnce;
  if (runOn) raw.checks.runOn = runOn;
  raw.worktrees.folder = '../example-wt';
  change(raw);
  return validConfig(raw);
}

/** The world of `checksWorld` under `modeConfig(mode)`; `atCloud` holds, for each `aws` call, the queue's places then and its history by then. */
export async function modeWorld(mode, { script = {}, ...options } = {}) {
  const atCloud = [];
  let world = null;
  const watched = { ...script, '*': () => {
    atCloud.push({ places: readState(world.queued.dir), lines: world.lines().map(({ event, what, outcome }) => [event, outcome ?? what]) });
    return null;
  } };
  world = await checksWorld({ ...options, script: watched });
  useConfig(modeConfig(mode));
  return {
    ...world,
    atCloud,
    state: () => openState(world.context.stateDir).data,
    heavyRows: ({ checks }) => checks.filter(({ name }) => name === PYTEST || name === NODE_TEST).map(({ name, exitCode, remote }) => ({ name, exitCode, ...(remote === undefined ? {} : { remote }) })),
  };
}
