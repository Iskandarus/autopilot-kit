// The fixture of the cloud-account cases: the world of the cloud-places cases under the short form of the section, with the machine's accounts file and the readers of what a gate left.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SHORT, removeAccounts } from '../../checks/remote/support.mjs';
import { cloudWorld } from '../cloud-places/support.mjs';

export const shortForm = (raw) => {
  raw.remote = { ...SHORT };
};

/** The world of `cloudWorld` whose section names the entry `main`; `logs()` is the text of every log of the gates. */
export async function accountWorld(mode, options) {
  const world = await cloudWorld({ change: shortForm, ...mode }, options);
  const folder = join(world.github.commonDir, 'autopilot', 'logs');
  return {
    ...world,
    logs: () => (existsSync(folder) ? readdirSync(folder).map((name) => readFileSync(join(folder, name), 'utf8')).join('') : ''),
    async close() {
      removeAccounts();
      await world.close();
    },
  };
}
