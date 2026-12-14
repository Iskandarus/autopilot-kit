// The run of the step under the short form of the section with a given entry, and the sizes the cases try.

import { useConfig } from '../../../../../config/active.mjs';
import { validConfig } from '../../../../../config/load.mjs';
import { readState } from '../../../../resources/support.mjs';
import { ENTRY, SHORT, fakeAws, remoteConfig, runStep, started, twoCommits, writeAccounts } from '../../support.mjs';

export const IMAGE = SHORT.image;
export const PROJECT = { account: 'main', image: IMAGE };
export const SIZED = { ...ENTRY, cpu: 4096, memory: 8192 };

/** Puts the entry `main` with `entry` into the machine's file. */
export const writeEntry = (entry) => writeAccounts({ main: entry });

/** Runs `pytest -q` under `remote`; answers the step's line and output, the fake `aws` and the places held at `run-task`. */
export async function ranUnder(remote, { script = {}, root = twoCommits().root } = {}) {
  const previous = useConfig(validConfig(remoteConfig(remote)));
  let held = [];
  const fake = fakeAws({ script: { ...script, 'ecs run-task': script['ecs run-task'] ?? (() => {
    held = readState(process.env.AUTOPILOT_RESOURCES_DIR);
    return started();
  }) } });
  const result = await runStep(['pytest -q'], { root });
  useConfig(previous);
  return { ...result, fake, held };
}
