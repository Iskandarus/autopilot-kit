// Run by name as `ask-parent.mjs <step>`: asks the queue of AUTOPILOT_RESOURCES_DIR for a place as the heavy part of that step does and prints what it got; a place it would have to join is refused, so it never waits.

import { join } from 'node:path';
import { useConfig } from '../../../config/active.mjs';
import { runHeavy } from '../../../owner/heavy.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { resourcesDir } from '../../../resources/store.mjs';

const [step] = process.argv.slice(2);
let asked = 0;

const queue = {
  ...openQueue(),
  join: async () => {
    asked += 1;
    throw new Error('a place of its own was asked for');
  },
};
const check = { name: 'heavy', command: process.execPath, args: ['-e', '0'], cwd: resourcesDir(), timeoutMs: 60 * 1000 };

useConfig({ repository: 'example-owner/example-sandbox', checks: { priority: 'belowNormal' } });
const { refusal = null, runs = [] } = await runHeavy({ queue }, { step, what: step, joinsParent: step === 'checks' }, { heavy: [check], root: resourcesDir(), log: join(resourcesDir(), 'heavy.log'), history: null });
process.stdout.write(JSON.stringify({ asked, refusal, passed: runs.map(({ failed }) => !failed), parent: process.ppid }));
