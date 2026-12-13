// A writer process of the state file's tests: `mark-posts.mjs <state folder> <name> <count>` prints `ready`, waits for a line on its input and marks `count` posts under its own name.

import { markPosted } from '../../../service/state.mjs';

const [stateDir, name, count] = process.argv.slice(2);

process.stdin.once('data', () => {
  for (let index = 0; index < Number(count); index += 1) markPosted(stateDir, `${name} ${index}`);
  process.stdin.destroy();
});
process.stdout.write('ready\n');
