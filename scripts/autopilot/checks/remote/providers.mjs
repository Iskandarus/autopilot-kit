// The registry of the providers a heavy check can run on outside this computer, by the name `remote.provider` gives each; what a provider answers is in .claude/skills/autopilot/references/remote-checks.md, under The contract of a provider.

import { aws } from './providers/aws/provider.mjs';
import { command } from './providers/command/provider.mjs';
import { ssh } from './providers/ssh/provider.mjs';

const DEFAULT = 'aws';

export const providers = new Map([[DEFAULT, aws], ['command', command], ['ssh', ssh]]);

/** The name of the provider a section or an entry of the machine's file goes to, the default when it names none. */
export const providerName = ({ provider = DEFAULT }) => provider;

/** The provider of the `remote` section, whose name the configuration check has read. */
export const providerOf = (remote) => providers.get(providerName(remote));
