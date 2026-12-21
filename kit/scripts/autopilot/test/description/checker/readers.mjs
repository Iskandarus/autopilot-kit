// How each setting of the description is read back through the kit's own code: the value the kit takes when the file names none, the value it loads for an answer, and the answers it refuses.

import { runOn } from '../../../config/active.mjs';
import { LOCAL_LIMIT_MINUTES, validConfig } from '../../../config/load.mjs';
import { DEFAULT_AT_ONCE, LIFTABLE } from '../../../config/rules.mjs';
import { sandboxConfig } from '../../config/support.mjs';

const REMOTE = { account: 'main', image: 'example/image:1', cpu: 1024, memory: 2048 };

const baseConfig = ({ remote = false } = {}) => (remote ? { ...sandboxConfig(), remote: REMOTE } : sandboxConfig());

const withField = (raw, field, value) => {
  const [head, ...rest] = field.split('.');
  if (rest.length === 0) return { ...raw, [head]: value };
  return { ...raw, [head]: { ...raw[head], [rest.join('.')]: value } };
};

const reading = (field, take, options = {}) => ({
  fallback: () => take(validConfig(baseConfig())),
  load: (value) => take(validConfig(withField(baseConfig(options), field, value))),
  refused: [],
  ...options.extra,
});

export const READERS = {
  'tasks.atOnce': { ...reading('tasks.atOnce', (loaded) => loaded.tasks.atOnce), refused: [0, 1.5, -1, '3'], kitDefault: DEFAULT_AT_ONCE },
  liftedBans: { ...reading('liftedBans', (loaded) => loaded.liftedBans), refused: [['x'], 'gh api'], offered: Object.keys(LIFTABLE) },
  'checks.runOn': {
    fallback: () => runOn(validConfig(baseConfig())),
    load: (value) => runOn(validConfig(withField(baseConfig({ remote: true }), 'checks.runOn', value))),
    refused: ['sky'],
    refusedWithoutRemote: ['cloud', 'hybrid'],
    loadWithoutRemote: (value) => runOn(validConfig(withField(baseConfig(), 'checks.runOn', value))),
  },
  'checks.localLimitMinutes': { ...reading('checks.localLimitMinutes', (loaded) => loaded.checks.localLimitMinutes), refused: [0, -5, true, '5'], kitDefault: LOCAL_LIMIT_MINUTES },
};
