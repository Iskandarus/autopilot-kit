// A process that runs the host step `count` times in the project at `root` once a line comes on its stdin, and prints the answers as JSON.

import { once } from 'node:events';
import { join } from 'node:path';
import { openProject } from '../../../config/active.mjs';
import { runStep } from '../../../skill.mjs';

const [root, count, ...args] = process.argv.slice(2);
openProject(root);
process.stdout.write('ready\n');
await once(process.stdin, 'data');
const answers = [];
for (let call = 0; call < Number(count); call += 1) answers.push(await runStep('host-session', { root, stateDir: join(root, '.autopilot') }, args));
process.stdout.write(JSON.stringify(answers));
process.stdin.destroy();
